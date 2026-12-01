"use client";

import React, { Suspense, useEffect, useState, useCallback, useMemo } from 'react';
import { useSearchParams } from 'next/navigation';
import { supabase } from '@/lib/supabase';
import { translateFolklore } from '@/lib/api-client';
import '@/app/globals.css';
import './collection.css'; // We will create this next for specific styles

type SurveyRecord = {
    id: string;
    created_at: string;
    visitor_type: string | null;
    yokai_name: string | null;
    yokai_desc: string | null;
    yokai_image_b64?: string | null;
    // Survey answers: loaded and shown in the staff view only.
    pre_origin?: string | null;
    pre_age?: string | null;
    pre_gender?: string | null;
    pre_familiarity?: number | null;
    pre_yokai_perception?: string | null;
    post_impression?: string | null;
    post_theme?: string | null;
    post_action?: number | null;
    post_completed?: boolean;
};

// The public gallery shows the yokai only.
// Images are not part of the list: each tile loads its own from
// /api/yokai-image?id=<id> as it scrolls into view.
const PUBLIC_COLUMNS = 'id, created_at, yokai_name, yokai_desc';
const STAFF_COLUMNS = `${PUBLIC_COLUMNS}, visitor_type, pre_origin, pre_age, pre_gender, pre_familiarity, pre_yokai_perception, post_impression, post_theme, post_action, post_completed`;
const imageUrl = (id: string) => `/api/yokai-image?id=${id}`;

// Realtime rows arrive whole; the image is dropped so it is not held twice.
function withoutImage(record: SurveyRecord): SurveyRecord {
    const { yokai_image_b64: _image, ...rest } = record;
    void _image;
    return rest;
}

// Map perception types to Japanese strings
const PERCEPTION_MAP: Record<string, string> = {
    character: 'キャラクター',
    culture: '歴史・文化',
    psychology: '心理・現象',
    none: 'とくにない',
};

const COPY = {
    ja: {
        title: '蒐集目録', subtitle: 'YOKAI ARCHIVES', loading: '読み込み中...', noImage: '無形',
        story: '【 縁起 】', noStory: '物語は語られていない...', yours: 'あなたの妖怪', close: '閉じる',
    },
    en: {
        title: 'Yokai Archives', subtitle: 'YOKAI MADE BY VISITORS', loading: 'Loading...', noImage: 'Formless',
        story: 'Origin story', noStory: 'No story has been told...', yours: 'Your yokai', close: 'Close',
        translating: 'Translating...', translationFailed: 'The English translation is not available right now. Showing the original.',
        showOriginal: 'Show the Japanese original', hideOriginal: 'Hide the Japanese original',
    },
};

const JAPANESE_TEXT = /[぀-ヿ㐀-鿿]/;

type Translation = { name: string; reading: string; story: string } | 'failed';

function CollectionContent() {
    const searchParams = useSearchParams();
    // /collection?staff=1 sits behind the PIN (see proxy.ts) and adds the survey answers.
    const isStaffView = searchParams.has('staff');
    // ?mine=<id> comes from the end of /demo: that participant's yokai is shown first.
    const mineId = searchParams.get('mine');
    const [locale, setLocaleState] = useState<'ja' | 'en'>(searchParams.get('lang') === 'en' ? 'en' : 'ja');
    const isEnglish = locale === 'en';
    const [surveys, setSurveys] = useState<SurveyRecord[]>([]);
    const [isLoading, setIsLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);
    const [selectedYokai, setSelectedYokai] = useState<SurveyRecord | null>(null);
    const [translations, setTranslations] = useState<Record<string, Translation>>({});
    const [showOriginal, setShowOriginal] = useState(false);
    const [missingImages, setMissingImages] = useState<ReadonlySet<string>>(new Set());
    const markMissing = useCallback((id: string) => setMissingImages(prev => new Set(prev).add(id)), []);

    const setLocale = useCallback((next: 'ja' | 'en') => {
        setLocaleState(next);
        const url = new URL(window.location.href);
        if (next === 'en') url.searchParams.set('lang', 'en'); else url.searchParams.delete('lang');
        window.history.replaceState(null, '', url);
    }, []);

    const ordered = useMemo(() => {
        if (!mineId) return surveys;
        const mine = surveys.find(s => s.id === mineId);
        return mine ? [mine, ...surveys.filter(s => s.id !== mineId)] : surveys;
    }, [surveys, mineId]);

    // English readers get the yokai they open translated; the result is kept for this visit.
    const selectedId = selectedYokai?.id;
    const needsTranslation = !!selectedYokai && isEnglish
        && JAPANESE_TEXT.test(`${selectedYokai.yokai_name ?? ''}${selectedYokai.yokai_desc ?? ''}`)
        && !translations[selectedYokai.id];
    useEffect(() => {
        if (!needsTranslation || !selectedYokai) return;
        const controller = new AbortController();
        const record = selectedYokai;
        translateFolklore(
            [{ id: record.id, kaiiName: record.yokai_name ?? '', content: record.yokai_desc ?? '', location: '' }],
            controller.signal,
            'visitor',
        ).then(result => {
            const hit = result.translations.find(t => t.id === record.id);
            setTranslations(prev => ({ ...prev, [record.id]: hit ? { name: hit.gloss, reading: hit.reading, story: hit.summary } : 'failed' }));
        }).catch(() => {
            if (!controller.signal.aborted) setTranslations(prev => ({ ...prev, [record.id]: 'failed' }));
        });
        return () => controller.abort();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [needsTranslation, selectedId]);

    useEffect(() => {
        const fetchSurveys = async () => {
            try {
                setIsLoading(true);
                // We only want to show ones that actually have a Yokai generated
                const { data, error } = await supabase
                    .from('surveys')
                    .select(isStaffView ? STAFF_COLUMNS : PUBLIC_COLUMNS)
                    .not('yokai_name', 'is', null)
                    .order('created_at', { ascending: false });

                if (error) throw error;
                if (data) setSurveys(data as unknown as SurveyRecord[]);
            } catch (err: unknown) {
                console.error(err);
                setError(err instanceof Error ? err.message : String((err as { message?: unknown })?.message ?? err));
            } finally {
                setIsLoading(false);
            }
        };

        fetchSurveys();

        // Real-time subscription to see new Yokais pop up immediately
        const channel = supabase.channel('collection-changes')
            .on('postgres_changes', { event: '*', schema: 'public', table: 'surveys' }, (payload) => {
                if (payload.eventType === 'INSERT') {
                    const newRec = withoutImage(payload.new as SurveyRecord);
                    if (newRec.yokai_name) {
                        setSurveys(prev => [newRec, ...prev]);
                    }
                } else if (payload.eventType === 'UPDATE') {
                    const updatedRec = withoutImage(payload.new as SurveyRecord);
                    setSurveys(prev => {
                        // If it just got a yokai_name, we might need to add it, or update existing
                        const exists = prev.some(s => s.id === updatedRec.id);
                        if (exists) {
                            return prev.map(s => s.id === updatedRec.id ? { ...s, ...updatedRec } : s);
                        } else if (updatedRec.yokai_name) {
                            return [updatedRec, ...prev];
                        }
                        return prev;
                    });
                } else if (payload.eventType === 'DELETE') {
                    setSurveys(prev => prev.filter(s => s.id !== payload.old.id));
                }
            })
            .subscribe();

        return () => {
            supabase.removeChannel(channel);
        };
    }, [isStaffView]);

    const openModal = useCallback((yokai: SurveyRecord) => {
        setSelectedYokai(yokai);
        setShowOriginal(false);
        // Prevent background scrolling when modal is open
        document.body.style.overflow = 'hidden';
    }, []);

    const closeModal = useCallback(() => {
        setSelectedYokai(null);
        document.body.style.overflow = 'auto';
    }, []);

    const copy = COPY[locale];

    if (isLoading) {
        return (
            <div className="collection-loading">
                <div className="generation-wait">{copy.loading}</div>
            </div>
        );
    }

    if (error) {
        return <div className="collection-error">Error: {error}</div>;
    }

    const selectedTranslation = selectedYokai && isEnglish ? translations[selectedYokai.id] : undefined;
    const isTranslating = needsTranslation;
    const translated = selectedTranslation && selectedTranslation !== 'failed' ? selectedTranslation : null;

    return (
        <div data-yokai-zone="collection-main" className="collection-container fade-in" lang={locale}>
            <div className="collection-lang" role="group" aria-label="Language">
                <button type="button" lang="ja" aria-pressed={!isEnglish} onClick={() => setLocale('ja')}>日本語</button>
                <button type="button" lang="en" aria-pressed={isEnglish} onClick={() => setLocale('en')}>English</button>
            </div>
            <header className="collection-header">
                <h1 className="collection-title">{copy.title}</h1>
                <p className="label" style={{ marginTop: '0.5rem' }}>{copy.subtitle}</p>
                <div className="jp-separator">・</div>
            </header>

            {/* Masonry-like Grid */}
            <div className="yokai-grid">
                {ordered.map(survey => (
                    <div
                        key={survey.id}
                        className={`yokai-tile float-up${survey.id === mineId ? ' is-mine' : ''}`}
                        onClick={() => openModal(survey)}
                    >
                        <div className="tile-image-wrapper">
                            {!missingImages.has(survey.id) ? (
                                <img src={imageUrl(survey.id)} alt={survey.yokai_name || ''} loading="lazy" decoding="async" onError={() => markMissing(survey.id)} />
                            ) : (
                                <div className="no-image">{copy.noImage}</div>
                            )}
                            {survey.id === mineId && <div className="tile-mine-badge">{copy.yours}</div>}
                            <div className="tile-overlay">
                                <div className="tile-name">{survey.yokai_name}</div>
                            </div>
                        </div>
                    </div>
                ))}
            </div>

            {/* Detail Modal */}
            {selectedYokai && (
                <div className="yokai-modal-backdrop fade-in" onClick={closeModal}>
                    <div className="yokai-modal-content" onClick={e => e.stopPropagation()}>
                        <button className="modal-close" onClick={closeModal} aria-label={copy.close}>×</button>

                        <div className="modal-inner">
                            <div className="modal-image-col">
                                <div className="reveal-image-frame ink-bleed-border">
                                    {!missingImages.has(selectedYokai.id) && (
                                        <img src={imageUrl(selectedYokai.id)} alt={selectedYokai.yokai_name || ''} />
                                    )}
                                </div>
                                {translated ? (
                                    <>
                                        <h2 className="reveal-name ink-spread">{translated.reading || translated.name}</h2>
                                        {translated.reading && translated.name && <p className="collection-gloss">{translated.name}</p>}
                                        <p className="collection-gloss" lang="ja" style={{ opacity: 0.55 }}>{selectedYokai.yokai_name}</p>
                                    </>
                                ) : (
                                    <h2 className="reveal-name ink-spread">{selectedYokai.yokai_name}</h2>
                                )}
                                <p className="label" style={{ textAlign: 'center', marginTop: '4px' }}>ID: ...{selectedYokai.id.substring(selectedYokai.id.length - 6)}</p>
                            </div>

                            <div className="modal-info-col">
                                <div className="info-section">
                                    <h3 className="section-label">{selectedYokai.id === mineId ? `${copy.story} · ${copy.yours}` : copy.story}</h3>
                                    {isTranslating && <p className="collection-note">{COPY.en.translating}</p>}
                                    {selectedTranslation === 'failed' && <p className="collection-note">{COPY.en.translationFailed}</p>}
                                    {!isTranslating && (
                                        <p className="reveal-narrative" lang={translated ? 'en' : undefined} style={{ textAlign: 'left', marginTop: 0, paddingRight: '1rem' }}>
                                            {translated ? translated.story : (selectedYokai.yokai_desc || copy.noStory)}
                                        </p>
                                    )}
                                    {translated && selectedYokai.yokai_desc && (
                                        <>
                                            <button type="button" className="collection-original-toggle" onClick={() => setShowOriginal(v => !v)} aria-expanded={showOriginal}>
                                                {showOriginal ? COPY.en.hideOriginal : COPY.en.showOriginal}
                                            </button>
                                            {showOriginal && (
                                                <p className="reveal-narrative" lang="ja" style={{ textAlign: 'left', marginTop: '0.8rem', paddingRight: '1rem', opacity: 0.7 }}>
                                                    {selectedYokai.yokai_desc}
                                                </p>
                                            )}
                                        </>
                                    )}
                                </div>

                                {isStaffView && <div className="info-section survey-results">
                                    <h3 className="section-label">【 来訪者記録 】</h3>
                                    <div className="survey-grid">
                                        <div className="survey-item">
                                            <span className="survey-key">属性</span>
                                            <span className="survey-val">{selectedYokai.visitor_type || '—'}</span>
                                        </div>
                                        <div className="survey-item">
                                            <span className="survey-key">出身地</span>
                                            <span className="survey-val">{selectedYokai.pre_origin || '—'}</span>
                                        </div>
                                        <div className="survey-item">
                                            <span className="survey-key">年齢層</span>
                                            <span className="survey-val">{selectedYokai.pre_age || '—'}</span>
                                        </div>
                                        <div className="survey-item">
                                            <span className="survey-key">性別</span>
                                            <span className="survey-val">{selectedYokai.pre_gender || '—'}</span>
                                        </div>
                                        <div className="survey-item">
                                            <span className="survey-key">妖怪観</span>
                                            <span className="survey-val">{PERCEPTION_MAP[selectedYokai.pre_yokai_perception || ''] || selectedYokai.pre_yokai_perception || '—'}</span>
                                        </div>
                                    </div>
                                </div>}

                                {isStaffView && selectedYokai.post_completed && (
                                    <div className="info-section survey-results">
                                        <h3 className="section-label">【 体験後記録 】</h3>
                                        {selectedYokai.post_impression && (
                                            <div className="post-impression">
                                                <span className="survey-key d-block">感想・気づき</span>
                                                <p className="survey-val mt-2">「{selectedYokai.post_impression}」</p>
                                            </div>
                                        )}
                                        <div className="survey-grid mt-3">
                                            <div className="survey-item">
                                                <span className="survey-key">主題・テーマ</span>
                                                <span className="survey-val">{selectedYokai.post_theme || '—'}</span>
                                            </div>
                                            <div className="survey-item">
                                                <span className="survey-key">行動変容意欲</span>
                                                <span className="survey-val">{selectedYokai.post_action ? `レベル ${selectedYokai.post_action}` : '—'}</span>
                                            </div>
                                        </div>
                                    </div>
                                )}
                            </div>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
}

export default function CollectionPage() {
    return <Suspense fallback={<div className="collection-loading" />}><CollectionContent /></Suspense>;
}
