/**
 * Client helper for API endpoints.
 */

import type { SearchResult } from './folklore-search';

export interface FolkloreSearchResponse {
    folklore: SearchResult[];
    searchQuery: string;
    searchEngine?: 'local-qwen' | 'local-e5';
    scoreType?: 'cosine';
    modelVersion?: string;
    corpusVersion?: string;
    paidApiCalls?: 0;
}

export interface ConceptResponse {
    concepts: Array<{
        source: 'db' | 'llm';
        name: string;
        reading: string;
        description: string;
        label: string;
        folkloreRef?: string;
        namingType?: string;
    }>;
    /** English reading aid for Japanese archive records, returned with the concept request. */
    folkloreSummaries?: Array<{
        folkloreRef: string;
        summary: string;
    }>;
    usedModel?: string;
}

export interface ImageResponse {
    imageBase64: string;
    imageMimeType: string;
    narrative: string;
    usedModel?: string;
    warnings?: string[];
}

type SearchCacheEntry = {
    value: FolkloreSearchResponse;
    expiresAt: number;
};

const SEARCH_CACHE_TTL_MS = 60_000;
const SEARCH_CLIENT_CACHE_SIZE = 64;
const CONCEPT_CACHE_TTL_MS = 60_000;
const CONCEPT_CLIENT_CACHE_SIZE = 64;
const IMAGE_CACHE_TTL_MS = 60_000;
const IMAGE_CLIENT_CACHE_SIZE = 24;
const IMAGE_CACHE_KEY_SEPARATOR = '||';
const SEARCH_CACHE_KEY_SEPARATOR = '|';

const searchClientCache = new Map<string, SearchCacheEntry>();
const searchClientInFlight = new Map<string, Promise<FolkloreSearchResponse>>();
const conceptClientCache = new Map<string, { value: ConceptResponse; expiresAt: number }>();
const conceptClientInFlight = new Map<string, Promise<ConceptResponse>>();
const imageClientCache = new Map<string, { value: ImageResponse; expiresAt: number }>();
const imageClientInFlight = new Map<string, Promise<ImageResponse>>();

function buildSearchCacheKey(handle: { id: string; text: string }, answers: Record<string, string>): string {
    const normalizedAnswers = Object.keys(answers)
        .sort()
        .map((key) => `${key}:${answers[key] ?? ''}`)
        .join('|');
    return `${handle.id}|${normalizedAnswers}`;
}

function setSearchCache(key: string, value: FolkloreSearchResponse) {
    if (searchClientCache.size >= SEARCH_CLIENT_CACHE_SIZE) {
        const oldestKey = searchClientCache.keys().next().value;
        if (oldestKey) {
            searchClientCache.delete(oldestKey);
        }
    }
    searchClientCache.set(key, { value, expiresAt: Date.now() + SEARCH_CACHE_TTL_MS });
}

function getSearchCache(key: string): FolkloreSearchResponse | null {
    const entry = searchClientCache.get(key);
    if (!entry) return null;
    if (entry.expiresAt < Date.now()) {
        searchClientCache.delete(key);
        return null;
    }
    return entry.value;
}

function buildConceptCacheKey(
    folklore: SearchResult[],
    answers: Record<string, string>,
    handle: { id: string; text: string },
    locale = 'ja',
): string {
    const sortedAnswerKeys = Object.keys(answers).sort();
    const normalizedAnswers = sortedAnswerKeys.map((key) => `${key}:${answers[key] ?? ''}`).join(SEARCH_CACHE_KEY_SEPARATOR);
    const folkloreSignature = folklore
        .slice(0, 3)
        .map((item) => item.id)
        .join(SEARCH_CACHE_KEY_SEPARATOR);
    return `${handle.id}|${normalizedAnswers}|${folkloreSignature}|${locale}`;
}

function getConceptCache(key: string): ConceptResponse | null {
    const entry = conceptClientCache.get(key);
    if (!entry) return null;
    if (entry.expiresAt < Date.now()) {
        conceptClientCache.delete(key);
        return null;
    }
    return entry.value;
}

function setConceptCache(key: string, value: ConceptResponse) {
    if (conceptClientCache.size >= CONCEPT_CLIENT_CACHE_SIZE) {
        const oldestKey = conceptClientCache.keys().next().value;
        if (oldestKey) {
            conceptClientCache.delete(oldestKey);
        }
    }
    conceptClientCache.set(key, { value, expiresAt: Date.now() + CONCEPT_CACHE_TTL_MS });
}

function buildImageCacheKey(
    concept: { name: string; reading: string; description: string },
    artStyle: string,
    visualInput: string,
    answers: Record<string, string>,
    generationVersion = 0,
): string {
    const sortedAnswerKeys = Object.keys(answers).sort();
    const answerSig = sortedAnswerKeys.map((key) => `${key}:${answers[key] ?? ''}`).join(IMAGE_CACHE_KEY_SEPARATOR);
    return `${concept.name}${IMAGE_CACHE_KEY_SEPARATOR}${concept.reading}${IMAGE_CACHE_KEY_SEPARATOR}${concept.description}${IMAGE_CACHE_KEY_SEPARATOR}${artStyle}${IMAGE_CACHE_KEY_SEPARATOR}${answerSig}${IMAGE_CACHE_KEY_SEPARATOR}${visualInput}${IMAGE_CACHE_KEY_SEPARATOR}${generationVersion}`;
}

function getImageCache(key: string): ImageResponse | null {
    const entry = imageClientCache.get(key);
    if (!entry) return null;
    if (entry.expiresAt < Date.now()) {
        imageClientCache.delete(key);
        return null;
    }
    return entry.value;
}

function setImageCache(key: string, value: ImageResponse) {
    if (imageClientCache.size >= IMAGE_CLIENT_CACHE_SIZE) {
        const oldestKey = imageClientCache.keys().next().value;
        if (oldestKey) {
            imageClientCache.delete(oldestKey);
        }
    }
    imageClientCache.set(key, { value, expiresAt: Date.now() + IMAGE_CACHE_TTL_MS });
}

// Image generation is already provider-cached and rate-limited server-side.
// Retrying a failed POST here can silently spend several image attempts.
const API_RETRY_MAX_ATTEMPTS = 1;
const API_RETRY_BASE_MS = 600;

type ApiError = Error & {
    status?: number;
};

function sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

function createAbortError(reason?: unknown): Error {
    const message =
        typeof reason === 'string' && reason.trim().length > 0
            ? reason
            : 'The request was aborted';

    try {
        return new DOMException(message, 'AbortError');
    } catch {
        const error = new Error(message);
        error.name = 'AbortError';
        return error;
    }
}

function isAbortError(error: unknown): boolean {
    if (!(error instanceof Error)) return false;
    return error.name === 'AbortError';
}

function throwIfAborted(signal?: AbortSignal): void {
    if (!signal?.aborted) return;
    throw createAbortError(signal.reason);
}

function withAbortSignal<T>(promise: Promise<T>, signal?: AbortSignal): Promise<T> {
    if (!signal) return promise;
    if (signal.aborted) {
        return Promise.reject(createAbortError(signal.reason));
    }

    return new Promise<T>((resolve, reject) => {
        const onAbort = () => {
            cleanup();
            reject(createAbortError(signal.reason));
        };

        const cleanup = () => {
            signal.removeEventListener('abort', onAbort);
        };

        signal.addEventListener('abort', onAbort, { once: true });

        promise.then(
            (value) => {
                cleanup();
                resolve(value);
            },
            (error) => {
                cleanup();
                reject(error);
            }
        );
    });
}

function isRetryableError(error: unknown): boolean {
    if (isAbortError(error)) return false;
    if (error && typeof error === 'object' && 'status' in error) {
        const status = Number((error as { status?: unknown }).status);
        if (Number.isFinite(status)) {
            return (
                (status >= 500 && status < 600) ||
                status === 408 ||
                status === 409
                ||
                status === 429
            );
        }
    }

    if (error instanceof Error) {
        const message = error.message.toLowerCase();
        return message.includes('failed to fetch') || message.includes('network');
    }

    return false;
}

function shouldLogRequestError(error: unknown): error is ApiError {
    return error instanceof Error;
}

async function requestJsonInternal<T>(
    pathname: string,
    body: unknown,
    attempt = 1
): Promise<T> {
    const init: RequestInit = {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
    };

    try {
        const res = await fetch(pathname, init);
        if (!res.ok) {
            const payload = await res.json().catch(() => null);
            const message = typeof payload === 'object' && payload && typeof (payload as { error?: unknown }).error === 'string'
                ? (payload as { error: string }).error
                : `Request failed: ${res.status}`;
            const err = new Error(message) as ApiError;
            err.status = res.status;
            throw err;
        }

        return (await res.json()) as T;
    } catch (error) {
        if (attempt < API_RETRY_MAX_ATTEMPTS && isRetryableError(error)) {
            const delay = API_RETRY_BASE_MS * attempt + Math.random() * API_RETRY_BASE_MS;
            console.warn(
                `[${pathname}] retryable error, attempt ${attempt}/${API_RETRY_MAX_ATTEMPTS}: ${shouldLogRequestError(error) ? error.message : String(error)}`
            );
            await sleep(delay);
            return requestJsonInternal<T>(pathname, body, attempt + 1);
        }

        const message = shouldLogRequestError(error) ? error.message : 'Request failed';
        throw new Error(message);
    }
}

/**
 * Phase 1' からの伝承検索 API
 */
export async function searchFolklore(
    handle: { id: string; text: string },
    answers: Record<string, string>,
    signal?: AbortSignal
): Promise<FolkloreSearchResponse> {
    throwIfAborted(signal);

    const cacheKey = buildSearchCacheKey(handle, answers);
    const cached = getSearchCache(cacheKey);
    if (cached) {
        return cached;
    }

    const inFlight = searchClientInFlight.get(cacheKey);
    if (inFlight) {
        return withAbortSignal(inFlight, signal);
    }

    const sharedRequest = requestJsonInternal<FolkloreSearchResponse>('/api/search-folklore', { handle, answers })
        .then((result) => {
            setSearchCache(cacheKey, result);
            return result;
        });

    const trackedRequest = sharedRequest.finally(() => {
        if (searchClientInFlight.get(cacheKey) === trackedRequest) {
            searchClientInFlight.delete(cacheKey);
        }
    });
    searchClientInFlight.set(cacheKey, trackedRequest);

    return withAbortSignal(trackedRequest, signal);
}

/**
 * 伝承表示 → 概念生成 API
 */
export async function generateConcepts(
    folklore: SearchResult[],
    answers: Record<string, string>,
    handle: { id: string; text: string },
    signal?: AbortSignal,
    locale: 'ja' | 'en' = 'ja',
): Promise<ConceptResponse> {
    throwIfAborted(signal);

    const cacheKey = buildConceptCacheKey(folklore, answers, handle, locale);
    const cached = getConceptCache(cacheKey);
    if (cached) {
        return cached;
    }

    const inFlight = conceptClientInFlight.get(cacheKey);
    if (inFlight) {
        return withAbortSignal(inFlight, signal);
    }

    const sharedRequest = requestJsonInternal<ConceptResponse>('/api/generate-concepts', { folklore, answers, handle, locale })
        .then((result) => {
            setConceptCache(cacheKey, result);
            return result;
        });

    const trackedRequest = sharedRequest.finally(() => {
        if (conceptClientInFlight.get(cacheKey) === trackedRequest) {
            conceptClientInFlight.delete(cacheKey);
        }
    });
    conceptClientInFlight.set(cacheKey, trackedRequest);

    return withAbortSignal(trackedRequest, signal);
}

/**
 * Phase 3 画像生成 API
 */
export async function generateImage(
    concept: { name: string; reading: string; description: string },
    artStyle: string,
    visualInput: string,
    answers: Record<string, string>,
    signal?: AbortSignal,
    folklore?: Array<{ kaiiName: string; content: string; location?: string }>,
    generationVersion = 0,
    locale: 'ja' | 'en' = 'ja',
): Promise<ImageResponse> {
    throwIfAborted(signal);

    const cacheKey = buildImageCacheKey(concept, artStyle, visualInput, answers, generationVersion) + IMAGE_CACHE_KEY_SEPARATOR + locale;
    const cached = getImageCache(cacheKey);
    if (cached) {
        return cached;
    }

    const inFlight = imageClientInFlight.get(cacheKey);
    if (inFlight) {
        return withAbortSignal(inFlight, signal);
    }

    const sharedRequest = requestJsonInternal<ImageResponse>('/api/generate-image', { concept, artStyle, visualInput, answers, folklore: folklore || [], generationVersion, locale })
        .then((result) => {
            setImageCache(cacheKey, result);
            return result;
        });

    const trackedRequest = sharedRequest.finally(() => {
        if (imageClientInFlight.get(cacheKey) === trackedRequest) {
            imageClientInFlight.delete(cacheKey);
        }
    });
    imageClientInFlight.set(cacheKey, trackedRequest);

    return withAbortSignal(trackedRequest, signal);
}

export interface EventAppraisalResponse {
    event: { text: string };
    appraisals: Array<{ id: string; text: string; sourceSpan: string; basis: 'grounded' | 'interpretation'; verified: true }>;
    usedModel?: string;
    droppedUnverified?: number;
}

export interface SearchEventsResponse {
    ranked: Array<{ id: string; name: string; summary: string; prefecture: string; route: 'event' | 'appraisal' | 'both'; rank: number }>;
    corpusVersion: string;
    branchSizes: { event: number; appraisal: number };
    paidApiCalls: 0;
}

const eventAppraisalCache = new Map<string, { value: EventAppraisalResponse; expiresAt: number }>();
const eventAppraisalInFlight = new Map<string, Promise<EventAppraisalResponse>>();
const searchEventsCache = new Map<string, { value: SearchEventsResponse; expiresAt: number }>();
const searchEventsInFlight = new Map<string, Promise<SearchEventsResponse>>();

function buildEventAppraisalCacheKey(handle: { id: string; text: string }, answers: Record<string, string>, locale: string): string {
    return [handle.id, handle.text, ...Object.keys(answers).sort().map((k) => `${k}=${answers[k]}`), locale].join(SEARCH_CACHE_KEY_SEPARATOR);
}

/**
 * Reads the account into an event statement and appraisal candidates
 * (paper §4.1 "Reading the account into event and appraisal").
 */
export async function generateEventAppraisal(
    handle: { id: string; text: string },
    answers: Record<string, string>,
    signal?: AbortSignal,
    locale: 'ja' | 'en' = 'ja',
): Promise<EventAppraisalResponse> {
    throwIfAborted(signal);
    const cacheKey = buildEventAppraisalCacheKey(handle, answers, locale);
    const cached = eventAppraisalCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) return cached.value;

    const inFlight = eventAppraisalInFlight.get(cacheKey);
    if (inFlight) return withAbortSignal(inFlight, signal);

    const sharedRequest = requestJsonInternal<EventAppraisalResponse>('/api/generate-event-appraisal', { handle, answers, locale })
        .then((result) => {
            // An empty result (rate-limit cooldown, provider failure) must not be cached, or a retry would replay it.
            if (result.event.text && result.appraisals.length > 0) {
                eventAppraisalCache.set(cacheKey, { value: result, expiresAt: Date.now() + CONCEPT_CACHE_TTL_MS });
            }
            return result;
        });
    const trackedRequest = sharedRequest.finally(() => {
        if (eventAppraisalInFlight.get(cacheKey) === trackedRequest) eventAppraisalInFlight.delete(cacheKey);
    });
    eventAppraisalInFlight.set(cacheKey, trackedRequest);
    return withAbortSignal(trackedRequest, signal);
}

/**
 * Retrieves folklore records given the event statement and the reader's
 * chosen appraisal, fused per paper §4.3: BM25+Ruri+RRF per branch, then
 * the combined condition takes each record's better rank across branches.
 */
export async function searchByEventAndAppraisal(
    handle: { id: string; text: string },
    answers: Record<string, string>,
    eventText: string,
    appraisalText: string,
    signal?: AbortSignal,
    limit = 5,
): Promise<SearchEventsResponse> {
    throwIfAborted(signal);
    const cacheKey = [buildEventAppraisalCacheKey(handle, answers, 'ja'), eventText, appraisalText, limit].join(SEARCH_CACHE_KEY_SEPARATOR);
    const cached = searchEventsCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) return cached.value;

    const inFlight = searchEventsInFlight.get(cacheKey);
    if (inFlight) return withAbortSignal(inFlight, signal);

    const sharedRequest = requestJsonInternal<SearchEventsResponse>('/api/search-events', { handle, answers, eventText, appraisalText, limit })
        .then((result) => {
            searchEventsCache.set(cacheKey, { value: result, expiresAt: Date.now() + SEARCH_CACHE_TTL_MS });
            return result;
        });
    const trackedRequest = sharedRequest.finally(() => {
        if (searchEventsInFlight.get(cacheKey) === trackedRequest) searchEventsInFlight.delete(cacheKey);
    });
    searchEventsInFlight.set(cacheKey, trackedRequest);
    return withAbortSignal(trackedRequest, signal);
}

export interface FolkloreTranslationResponse {
    translations: Array<{ id: string; reading: string; gloss: string; summary: string; place: string }>;
    usedModel?: string;
}

/**
 * English translations of Japanese archive records, for English sessions.
 * Every displayed record is sent, not only the ones a concept prompt sees.
 */
export async function translateFolklore(
    records: Array<{ id: string; kaiiName: string; content: string; location: string }>,
    signal?: AbortSignal,
    /** 'visitor' when the records are yokai that visitors made (the collection). */
    source: 'archive' | 'visitor' = 'archive',
): Promise<FolkloreTranslationResponse> {
    throwIfAborted(signal);
    return withAbortSignal(requestJsonInternal<FolkloreTranslationResponse>('/api/translate-folklore', { records, source }), signal);
}
