"use client";

import React, { useState, useEffect, useMemo } from 'react';
import { supabase } from '@/lib/supabase';
import { storeResearchToken } from '@/lib/research-log';
import { RESEARCH_CONSENT_VERSION } from '@/lib/research-versions';
import '@/app/globals.css';

const PREFECTURES = [
    "北海道", "青森県", "岩手県", "宮城県", "秋田県", "山形県", "福島県",
    "茨城県", "栃木県", "群馬県", "埼玉県", "千葉県", "東京都", "神奈川県",
    "新潟県", "富山県", "石川県", "福井県", "山梨県", "長野県", "岐阜県",
    "静岡県", "愛知県", "三重県", "滋賀県", "京都府", "大阪府", "兵庫県",
    "奈良県", "和歌山県", "鳥取県", "島根県", "岡山県", "広島県", "山口県",
    "徳島県", "香川県", "愛媛県", "高知県", "福岡県", "佐賀県", "長崎県",
    "熊本県", "大分県", "宮崎県", "鹿児島県", "沖縄県", "海外"
];

// Shown in the English form; the stored value stays the Japanese name above.
const PREFECTURES_EN: Record<string, string> = {
    "北海道": "Hokkaido", "青森県": "Aomori", "岩手県": "Iwate", "宮城県": "Miyagi", "秋田県": "Akita", "山形県": "Yamagata", "福島県": "Fukushima",
    "茨城県": "Ibaraki", "栃木県": "Tochigi", "群馬県": "Gunma", "埼玉県": "Saitama", "千葉県": "Chiba", "東京都": "Tokyo", "神奈川県": "Kanagawa",
    "新潟県": "Niigata", "富山県": "Toyama", "石川県": "Ishikawa", "福井県": "Fukui", "山梨県": "Yamanashi", "長野県": "Nagano", "岐阜県": "Gifu",
    "静岡県": "Shizuoka", "愛知県": "Aichi", "三重県": "Mie", "滋賀県": "Shiga", "京都府": "Kyoto", "大阪府": "Osaka", "兵庫県": "Hyogo",
    "奈良県": "Nara", "和歌山県": "Wakayama", "鳥取県": "Tottori", "島根県": "Shimane", "岡山県": "Okayama", "広島県": "Hiroshima", "山口県": "Yamaguchi",
    "徳島県": "Tokushima", "香川県": "Kagawa", "愛媛県": "Ehime", "高知県": "Kochi", "福岡県": "Fukuoka", "佐賀県": "Saga", "長崎県": "Nagasaki",
    "熊本県": "Kumamoto", "大分県": "Oita", "宮崎県": "Miyazaki", "鹿児島県": "Kagoshima", "沖縄県": "Okinawa",
};

const OVERSEAS = "海外";
const DEMO_VISITOR_TYPE = "デモ参加者";
const NATIONALITY_PREFIX = "国籍：";

// ISO 3166-1 alpha-2, without Japan. Names come from the browser in the form's language.
const COUNTRY_CODES = (
    'AD AE AF AG AI AL AM AO AR AS AT AU AW AZ BA BB BD BE BF BG BH BI BJ BM BN BO BR BS BT BW BY BZ ' +
    'CA CD CF CG CH CI CK CL CM CN CO CR CU CV CW CY CZ DE DJ DK DM DO DZ EC EE EG ER ES ET FI FJ FM FO FR ' +
    'GA GB GD GE GF GH GI GL GM GN GP GQ GR GT GU GW GY HK HN HR HT HU ID IE IL IN IQ IR IS IT JM JO ' +
    'KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MG MH MK ML MM MN MO MQ MR MT MU MV MW MX MY MZ ' +
    'NA NC NE NG NI NL NO NP NR NZ OM PA PE PF PG PH PK PL PR PS PT PW PY QA RE RO RS RU RW ' +
    'SA SB SC SD SE SG SI SK SL SM SN SO SR SS ST SV SY SZ TC TD TG TH TJ TL TM TN TO TR TT TV TW TZ ' +
    'UA UG US UY UZ VA VC VE VG VI VN VU WS XK YE ZA ZM ZW'
).split(' ');

function regionNames(locale: string): (code: string) => string {
    try {
        const names = new Intl.DisplayNames([locale], { type: 'region' });
        return code => names.of(code) ?? code;
    } catch {
        return code => code;
    }
}

const YOKAI_PERCEPTION_OPTIONS = [
    { value: 'character', label: 'アニメやゲームに出てくるキャラクター' },
    { value: 'scary', label: '夜道や暗い場所で感じる「怖いもの」' },
    { value: 'culture', label: '昔話や言い伝えに出てくる、土地にまつわる存在' },
    { value: 'psychology', label: '説明できないものに人間がつけた名前' },
    { value: 'spiritual', label: '神社やお寺、祭りなどに関係する存在' },
    { value: 'none', label: 'あまり考えたことがない' }
];

function ConsentScreen({ onAccept, onDecline, isDeclining, isEnglish }: { onAccept: () => void; onDecline: () => void; isDeclining: boolean; isEnglish: boolean }) {

    const infoItems = [
        {
            title: isEnglish ? 'Purpose' : '研究の目的',
            body: isEnglish ? 'This survey is part of an evaluation of the BAKEBAKE XR experience.' : '本アンケートは、「BAKEBAKE XR」の体験評価の一環として実施されます。'
        },
        {
            title: isEnglish ? 'How your answers are handled' : '回答の取扱い',
            body: isEnglish ? 'Answers are collected anonymously. We do not collect information that identifies you. The data is used only for research, experience evaluation, and improvement.' : '回答は匿名で収集され、個人を特定する情報は取得しません。収集したデータは統計的に処理し、研究・体験評価・改善目的以外には使用しません。'
        },
        {
            title: isEnglish ? 'Experience record' : '体験中の記録',
            body: isEnglish ? 'If you agree, we record what you write, the yokai and folklore references shown to you, and the edits you make. The image, name, and story of the yokai you make are shown in a gallery that other participants can view. Your survey answers are not shown there.' : '同意いただいた場合、入力した体験、表示された妖怪・伝承、体験中に行った修正を記録します。生成された妖怪の画像・名前・物語は、他の参加者が閲覧できるギャラリーに掲載されます。アンケートの回答は掲載しません。'
        },
        {
            title: isEnglish ? 'Time required' : '所要時間',
            body: isEnglish ? 'The survey has a short part before and after the experience, each taking about 1–2 minutes.' : 'アンケートは体験前・体験後の2回に分かれており、それぞれ1〜2分程度です。'
        },
        {
            title: isEnglish ? 'Voluntary participation' : '参加の任意性',
            body: isEnglish ? 'Participation is voluntary. You may stop at any time. Choosing not to answer will not affect the experience.' : '参加は任意です。途中で回答をやめることもできます。回答しなくても体験には一切影響しません。'
        },
    ];

    return (
        <div data-yokai-zone="survey-enter-consent" style={{
            minHeight: '100dvh',
            padding: '2rem 1rem 4rem 1rem',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'flex-start',
            gap: '2rem',
            overflowY: 'auto',
            width: '100%'
        }}>
            <div style={{
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                gap: '2rem',
                width: '100%',
                maxWidth: '600px',
                margin: '0 auto'
            }}>
                <h1 className="title-text" style={{ fontSize: '1.8rem', textAlign: 'center', letterSpacing: '0.1em' }}>
                    {isEnglish ? 'Research participation' : '研究参加のご案内'}
                </h1>

                <p className="body-text" style={{ textAlign: 'center', opacity: 0.8, lineHeight: 1.8 }}>
                    {isEnglish ? <>Before you decide whether to take the survey,<br />please read the following.</> : <>アンケートへのご協力をお願いするにあたり、<br />以下の内容をご確認ください。</>}
                </p>

                <div style={{
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '1.2rem',
                    width: '100%',
                    background: 'rgba(255, 255, 255, 0.03)',
                    padding: '1.5rem',
                    borderRadius: '8px',
                    border: '1px solid rgba(255, 255, 255, 0.1)'
                }}>
                    {infoItems.map((item, i) => (
                        <div key={i} style={{ display: 'flex', flexDirection: 'column', gap: '0.3rem' }}>
                            <span className="body-text" style={{ fontSize: '0.85rem', opacity: 0.6 }}>
                                {item.title}
                            </span>
                            <p className="body-text" style={{ fontSize: '0.95rem', lineHeight: 1.7, margin: 0 }}>
                                {item.body}
                            </p>
                        </div>
                    ))}
                </div>

                {/* 研究者情報 */}
                <div style={{
                    width: '100%',
                    background: 'rgba(255, 255, 255, 0.02)',
                    padding: '1.2rem 1.5rem',
                    borderRadius: '8px',
                    border: '1px solid rgba(255, 255, 255, 0.06)'
                }}>
                    <span className="body-text" style={{ fontSize: '0.8rem', opacity: 0.5, display: 'block', marginBottom: '0.6rem' }}>
                        {isEnglish ? 'Researchers' : '研究実施者'}
                    </span>
                    <div className="body-text" style={{ fontSize: '0.85rem', lineHeight: 1.9, opacity: 0.75 }}>
                        {(isEnglish ? [
                            'Hiroki Ichikura (Degree Programs in Systems and Information Engineering, University of Tsukuba)',
                            'Mirai Hoshikawa (Degree Programs in Systems and Information Engineering, University of Tsukuba)',
                            'Kosuke Shimizu (College of Media Arts, Science and Technology, University of Tsukuba)',
                            'Riri Ikebe (Department of History, Faculty of Humanities, Japan Women’s University)',
                        ] : [
                            '一倉 弘毅（筑波大学大学院 システム情報工学研究群）',
                            '干川 未来（筑波大学 システム情報工学研究群）',
                            '清水 紘輔（筑波大学 情報学群 情報メディア創成学類）',
                            '池辺 莉々（日本女子大学 文学部 史学科）',
                        ]).map(line => <p key={line} style={{ margin: '0 0 0.2rem 0' }}>{line}</p>)}
                        <p style={{ margin: '0.4rem 0 0', fontSize: '0.8rem' }}>
                            {isEnglish ? 'Contact: Shimizu (shimizu@ai.iit.tsukuba.ac.jp)' : '担当連絡先：清水（shimizu@ai.iit.tsukuba.ac.jp）'}
                        </p>
                    </div>
                </div>

                {/* CTA */}
                <div style={{
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    gap: '1rem',
                    marginTop: '0.5rem',
                    width: '100%'
                }}>
                    <button
                        onClick={onAccept}
                        className="interactive-button"
                        style={{ padding: '1.2rem', fontSize: '1.1rem', width: '100%' }}
                    >
                        {isEnglish ? 'I agree — continue to the survey' : '同意してアンケートに進む'}
                    </button>
                    <button
                        onClick={onDecline}
                        disabled={isDeclining}
                        className="body-text"
                        style={{
                            background: 'none',
                            border: 'none',
                            color: 'inherit',
                            cursor: 'pointer',
                            fontSize: '0.85rem',
                            opacity: 0.4,
                            textDecoration: 'underline',
                            padding: '0.5rem'
                        }}
                    >
                        {isDeclining ? (isEnglish ? 'Please wait...' : '処理中...') : (isEnglish ? 'Continue without the survey' : 'アンケートには回答せず体験に進む')}
                    </button>
                </div>
            </div>
        </div>
    );
}

type QuickAnswers = {
    familiarity: number;
    yokaiPerception: string;
    aiExperience: number;
    age: string;
    nationality: string;
    gender: string;
};

// The stored values match the exhibition form; the labels are shortened to fit one row.
const AGE_OPTIONS = [
    { value: '10代', ja: '〜19', en: '<20' },
    { value: '20代', ja: '20代', en: '20s' },
    { value: '30代', ja: '30代', en: '30s' },
    { value: '40代', ja: '40代', en: '40s' },
    { value: '50代以上', ja: '50代〜', en: '50+' },
];

const GENDER_OPTIONS = [
    { value: '男性', en: 'Man' },
    { value: '女性', en: 'Woman' },
    { value: 'その他', en: 'Other' },
];

const PERCEPTION_EN: Record<string, string> = {
    character: 'A character from anime or games',
    scary: 'Something frightening, felt on a dark road or in a dark place',
    culture: 'A place-bound being from old tales and oral traditions',
    psychology: 'A name people give to what they cannot explain',
    spiritual: 'A being connected with shrines, temples, or festivals',
    none: 'I have not thought much about it',
};

function chipStyle(selected: boolean): React.CSSProperties {
    return {
        padding: '0.9rem 0.6rem',
        background: selected ? 'rgba(255,255,255,0.2)' : 'transparent',
    };
}

/**
 * The demo's entry questions: one question per screen, answered with a tap
 * that moves straight on, ending with a short "about you" screen.
 */
function QuickEntryForm({ isEnglish, isSubmitting, error, onSubmit }: {
    isEnglish: boolean;
    isSubmitting: boolean;
    error: string;
    onSubmit: (answers: QuickAnswers) => void;
}) {
    const [step, setStep] = useState(0);
    const [familiarity, setFamiliarity] = useState<number | null>(null);
    const [yokaiPerception, setYokaiPerception] = useState('');
    const [aiExperience, setAiExperience] = useState<number | null>(null);
    const [age, setAge] = useState('');
    const [nationality, setNationality] = useState('');
    const [gender, setGender] = useState('');
    const [missing, setMissing] = useState(false);
    const countrySuggestions = useMemo(() => {
        const locale = isEnglish ? 'en' : 'ja';
        const nameOf = regionNames(locale);
        return ['JP', ...COUNTRY_CODES].map(nameOf).sort((a, b) => a.localeCompare(b, locale));
    }, [isEnglish]);
    const STEPS = 4;

    useEffect(() => {
        window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
    }, [step]);

    // A short pause lets the tapped answer light up before the next question.
    // A second quick tap on the same screen must not skip the next question.
    const advance = () => {
        const from = step;
        setTimeout(() => setStep(s => (s === from ? Math.min(from + 1, STEPS - 1) : s)), 180);
    };

    const scale = (value: number | null, set: (n: number) => void, low: string, high: string) => (
        <>
            <div style={{ display: 'flex', gap: '0.5rem', width: '100%' }}>
                {[1, 2, 3, 4, 5].map(num => (
                    <button
                        key={num}
                        type="button"
                        className={`interactive-button ${value === num ? 'active' : ''}`}
                        onClick={() => { set(num); advance(); }}
                        style={{ flex: 1, padding: '1.1rem 0', fontSize: '1.1rem', background: value === num ? 'rgba(255,255,255,0.2)' : 'transparent' }}
                    >
                        {num}
                    </button>
                ))}
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', width: '100%', fontSize: '0.8rem', opacity: 0.6 }}>
                <span>{low}</span>
                <span>{high}</span>
            </div>
        </>
    );

    const finish = () => {
        const typed = nationality.trim();
        if (!age || !typed) {
            setMissing(true);
            return;
        }
        if (familiarity === null || !yokaiPerception || aiExperience === null) {
            setStep(familiarity === null ? 0 : !yokaiPerception ? 1 : 2);
            return;
        }
        onSubmit({ familiarity, yokaiPerception, aiExperience, age, nationality: typed, gender });
    };

    const question = (text: string) => (
        <p className="title-text" style={{ fontSize: '1.2rem', lineHeight: 1.8, textAlign: 'center', fontWeight: 400, margin: 0 }}>{text}</p>
    );

    let body: React.ReactNode;
    if (step === 0) {
        body = <>
            {question(isEnglish ? 'How familiar are you with yokai or folklore?' : '「妖怪」や「伝承」に、どれくらい馴染みがありますか？')}
            {scale(familiarity, setFamiliarity, isEnglish ? 'Not at all' : '全くない', isEnglish ? 'Very familiar' : '非常にある')}
        </>;
    } else if (step === 1) {
        body = <>
            {question(isEnglish ? 'What does “yokai” mean to you?' : '「妖怪」に一番近いのは？')}
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.6rem', width: '100%' }}>
                {YOKAI_PERCEPTION_OPTIONS.map(opt => (
                    <button
                        key={opt.value}
                        type="button"
                        className={`interactive-button ${yokaiPerception === opt.value ? 'active' : ''}`}
                        onClick={() => { setYokaiPerception(opt.value); advance(); }}
                        style={{ ...chipStyle(yokaiPerception === opt.value), textAlign: 'left', fontSize: '0.92rem', lineHeight: 1.5 }}
                    >
                        {isEnglish ? PERCEPTION_EN[opt.value] : opt.label}
                    </button>
                ))}
            </div>
        </>;
    } else if (step === 2) {
        body = <>
            {question(isEnglish ? 'How often do you use generative AI (ChatGPT, image generators)?' : '生成AI（ChatGPT、画像生成AIなど）をどれくらい使いますか？')}
            {scale(aiExperience, setAiExperience, isEnglish ? 'Never' : '全くない', isEnglish ? 'Regularly' : '日常的に使う')}
        </>;
    } else {
        body = <>
            {question(isEnglish ? 'Last, a little about you' : '最後に、あなたについて')}
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.6rem', width: '100%' }}>
                <span className="body-text" style={{ fontSize: '0.9rem', opacity: 0.75 }}>{isEnglish ? 'Age' : '年齢'}</span>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5, 1fr)', gap: '0.4rem' }}>
                    {AGE_OPTIONS.map(opt => (
                        <button key={opt.value} type="button" className={`interactive-button ${age === opt.value ? 'active' : ''}`} onClick={() => setAge(opt.value)} style={{ ...chipStyle(age === opt.value), fontSize: '0.85rem' }}>
                            {isEnglish ? opt.en : opt.ja}
                        </button>
                    ))}
                </div>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.6rem', width: '100%' }}>
                <label className="body-text" htmlFor="quick-nationality" style={{ fontSize: '0.9rem', opacity: 0.75 }}>{isEnglish ? 'Nationality' : '国籍'}</label>
                <input
                    id="quick-nationality"
                    type="text"
                    className="glass-input"
                    list="quick-nationality-list"
                    autoComplete="off"
                    maxLength={64}
                    placeholder={isEnglish ? 'e.g. Japan, France' : '例：日本、アメリカ'}
                    value={nationality}
                    onChange={e => setNationality(e.target.value)}
                    style={{ padding: '1rem', width: '100%' }}
                />
                <datalist id="quick-nationality-list">
                    {countrySuggestions.map(name => <option key={name} value={name} />)}
                </datalist>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.6rem', width: '100%' }}>
                <span className="body-text" style={{ fontSize: '0.9rem', opacity: 0.75 }}>{isEnglish ? 'Gender (optional)' : '性別（任意）'}</span>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '0.4rem' }}>
                    {GENDER_OPTIONS.map(opt => (
                        <button key={opt.value} type="button" className={`interactive-button ${gender === opt.value ? 'active' : ''}`} onClick={() => setGender(g => g === opt.value ? '' : opt.value)} style={{ ...chipStyle(gender === opt.value), fontSize: '0.85rem' }}>
                            {isEnglish ? opt.en : opt.value}
                        </button>
                    ))}
                </div>
            </div>
            {(missing && (!age || !nationality.trim())) && (
                <div role="alert" style={{ color: '#ff6b6b', textAlign: 'center', fontSize: '0.9rem' }}>
                    {isEnglish ? 'Please choose your age and type your nationality.' : '年齢と国籍を入力してください。'}
                </div>
            )}
            {error && <div role="alert" style={{ color: '#ff6b6b', textAlign: 'center', fontSize: '0.9rem' }}>{error}</div>}
            <button type="button" className="interactive-button" disabled={isSubmitting} onClick={finish} style={{ width: '100%', padding: '1.2rem', fontSize: '1.1rem', marginTop: '0.5rem' }}>
                {isSubmitting ? (isEnglish ? 'Saving...' : '処理中...') : (isEnglish ? 'Start' : 'はじめる')}
            </button>
        </>;
    }

    return (
        <div data-yokai-zone="survey-enter-quick" style={{
            minHeight: '100dvh',
            padding: '2rem 1rem 3rem',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            width: '100%',
        }}>
            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '1.6rem', width: '100%', maxWidth: 480, margin: 'auto 0' }}>
                <div aria-label={isEnglish ? `Question ${step + 1} of ${STEPS}` : `${STEPS}問中${step + 1}問目`} style={{ display: 'flex', gap: '0.5rem' }}>
                    {Array.from({ length: STEPS }, (_, i) => (
                        <span key={i} style={{ width: 8, height: 8, borderRadius: '50%', background: 'currentColor', opacity: i <= step ? 0.85 : 0.2 }} />
                    ))}
                </div>
                {body}
                {step > 0 && (
                    <button type="button" onClick={() => setStep(s => s - 1)} className="body-text" style={{ background: 'none', border: 'none', color: 'inherit', cursor: 'pointer', fontSize: '0.85rem', opacity: 0.5, textDecoration: 'underline', padding: '0.5rem' }}>
                        {isEnglish ? 'Back' : '戻る'}
                    </button>
                )}
            </div>
        </div>
    );
}

/**
 * Consent screen and entry questionnaire. Creates the survey row (and the
 * research session when available), remembers its id on this device, and
 * hands the id to the caller, which decides where the participant goes next.
 * With `quick`, the questionnaire is the demo's tap-through version.
 */
export default function EntrySurvey({ isEnglish, onComplete, quick = false }: { isEnglish: boolean; onComplete: (id: string) => void; quick?: boolean }) {
    const [consentAccepted, setConsentAccepted] = useState(false);
    const [isDeclining, setIsDeclining] = useState(false);
    const [visitorType, setVisitorType] = useState("");
    const [origin, setOrigin] = useState("");
    const [country, setCountry] = useState("");
    const [familiarity, setFamiliarity] = useState<number | null>(null);
    const [preImage, setPreImage] = useState("");
    // New fields for SIGGRAPH evaluation
    const [age, setAge] = useState("");
    const [gender, setGender] = useState("");
    const [yokaiPerception, setYokaiPerception] = useState("");
    const [aiExperience, setAiExperience] = useState<number | null>(null);
    const [isSubmitting, setIsSubmitting] = useState(false);
    const countryOptions = useMemo(() => {
        const locale = isEnglish ? 'en' : 'ja';
        const nameOf = regionNames(locale);
        return COUNTRY_CODES.map(code => ({ code, name: nameOf(code) })).sort((a, b) => a.name.localeCompare(b.name, locale));
    }, [isEnglish]);
    const [error, setError] = useState("");

    useEffect(() => {
        window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
    }, [consentAccepted]);

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        setError("");

        // Question 4 (first image), 6 (gender) and 8 (AI experience) are optional.
        const missing = [
            !visitorType && 1,
            (!origin || (origin === OVERSEAS && !country)) && 2,
            !familiarity && 3,
            !age && 5,
            !yokaiPerception && 7,
        ].filter(Boolean);
        if (missing.length > 0) {
            setError(isEnglish ? `Please answer question ${missing.join(', ')}.` : `質問 ${missing.join('、')} にお答えください。`);
            return;
        }
        // Overseas visitors are stored with their country, in English for one spelling per country.
        const originValue = origin === OVERSEAS ? `${OVERSEAS}（${regionNames('en')(country)}）` : origin;

        await saveEntry({
            visitorType,
            origin: originValue,
            familiarity: familiarity as number,
            preImage: preImage.trim(),
            age,
            gender,
            yokaiPerception,
            aiExperience,
        });
    };

    // The demo has no visitor-type question; its rows are marked as demo
    // participants, and the typed nationality goes where the origin is kept.
    const handleQuickSubmit = (answers: QuickAnswers) => {
        setError("");
        void saveEntry({
            visitorType: DEMO_VISITOR_TYPE,
            origin: `${NATIONALITY_PREFIX}${answers.nationality}`,
            familiarity: answers.familiarity,
            preImage: '',
            age: answers.age,
            gender: answers.gender,
            yokaiPerception: answers.yokaiPerception,
            aiExperience: answers.aiExperience,
        });
    };

    const saveEntry = async ({ visitorType, origin: originValue, familiarity, preImage, age, gender, yokaiPerception, aiExperience }: {
        visitorType: string; origin: string; familiarity: number; preImage: string; age: string; gender: string; yokaiPerception: string; aiExperience: number | null;
    }) => {
        setIsSubmitting(true);

        try {
            const entryPayload = {
                visitorType,
                origin: originValue,
                familiarity,
                preImage,
                age,
                gender: gender || null,
                yokaiPerception,
                aiExperience,
                locale: isEnglish ? 'en' : 'ja',
                consentAccepted: true,
                consentVersion: RESEARCH_CONSENT_VERSION,
            };
            let newId = '';
            let researchToken = '';
            try {
                const response = await fetch('/api/research-session', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify(entryPayload),
                });
                if (response.ok) {
                    const result = await response.json() as { id?: string; token?: string };
                    newId = result.id || '';
                    researchToken = result.token || '';
                }
            } catch (researchError) {
                console.warn('Research logging could not be initialized:', researchError);
            }

            if (!newId) {
                const { data, error: dbError } = await supabase
                    .from('surveys')
                    .insert([{
                        visitor_type: visitorType, pre_origin: originValue, pre_familiarity: familiarity,
                        pre_image: preImage || null, pre_age: age, pre_gender: gender || null,
                        pre_yokai_perception: yokaiPerception, pre_ai_experience: aiExperience,
                    }])
                    .select();
                if (dbError) throw dbError;
                newId = data?.[0]?.id || '';
            }

            if (newId) {
                if (researchToken) storeResearchToken(newId, researchToken, true);
                // スマホのローカルストレージにIDを保存（誤って閉じた時の復帰用）
                localStorage.setItem('yokai_ticket_id', newId);
                onComplete(newId);
            } else throw new Error("Failed to create record");
        } catch (err: unknown) {
            console.error(err);
            setError(isEnglish ? 'A network error occurred. Please try again.' : '通信エラーが発生しました。もう一度お試しください。');
            setIsSubmitting(false);
        }
    };

    const handleDecline = async () => {
        setIsDeclining(true);
        try {
            const { data, error: dbError } = await supabase
                .from('surveys')
                .insert([{ survey_declined: true }])
                .select();
            if (dbError) throw dbError;
            if (data && data.length > 0) {
                const newId = data[0].id;
                localStorage.setItem('yokai_ticket_id', newId);
                onComplete(newId);
            }
        } catch (err) {
            console.error(err);
            setIsDeclining(false);
        }
    };

    if (!consentAccepted) {
        return (
            <ConsentScreen
                onAccept={() => setConsentAccepted(true)}
                onDecline={handleDecline}
                isDeclining={isDeclining}
                isEnglish={isEnglish}
            />
        );
    }

    if (quick) {
        return <QuickEntryForm isEnglish={isEnglish} isSubmitting={isSubmitting} error={error} onSubmit={handleQuickSubmit} />;
    }

    return (
        <div data-yokai-zone="survey-enter-page" style={{
            minHeight: '100dvh',
            padding: '2rem 1rem 4rem 1rem',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'flex-start', // Changed from center to allow scrolling top
            gap: '2rem',
            overflowY: 'auto', // Explicitly allow scrolling
            width: '100%'
        }}>
            <div style={{
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                gap: '2rem',
                width: '100%',
                maxWidth: '600px',
                margin: '0 auto'
            }}>
                <h1 className="title-text" style={{ fontSize: '2rem', textAlign: 'center' }}>
                    {isEnglish ? 'Participant survey' : '参加者アンケート'}
                </h1>

                <p className="body-text" style={{ textAlign: 'center', opacity: 0.8, maxWidth: '100%' }}>
                    {isEnglish ? 'Please answer a few questions before the yokai-making experience. Your answers are used only for research.' : '妖怪生成体験の前に、いくつか質問にお答えください。回答は研究目的でのみ利用されます。'}
                </p>

                <form data-yokai-zone="survey-enter-form" onSubmit={handleSubmit} style={{
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '2rem',
                    width: '100%',
                    background: 'rgba(255, 255, 255, 0.03)',
                    padding: 'clamp(1rem, 4vw, 2rem)',
                    borderRadius: '8px',
                    border: '1px solid rgba(255, 255, 255, 0.1)'
                }}>

                    {error && <div style={{ color: '#ff6b6b', textAlign: 'center' }}>{error}</div>}

                    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.8rem' }}>
                        <label className="body-text">{isEnglish ? '1. Which best describes you?' : '1. あなたについて'}<span style={{ color: '#ff6b6b', fontSize: '0.8rem', marginLeft: '0.5rem' }}>{isEnglish ? 'Required' : '必須'}</span></label>
                        <select
                            className="glass-input"
                            value={visitorType}
                            onChange={e => setVisitorType(e.target.value)}
                            style={{ padding: '1rem', width: '100%' }}
                        >
                            <option value="" disabled>{isEnglish ? 'Select one' : '選択してください'}</option>
                            <option value="一般来場者">{isEnglish ? 'General visitor' : '一般来場者'}</option>
                            <option value="妖怪・怪談の愛好家">{isEnglish ? 'Yokai or ghost-story enthusiast' : '妖怪・怪談の愛好家'}</option>
                            <option value="研究者・教育・文化関係者">{isEnglish ? 'Research, education, or culture professional' : '研究者・教育・文化関係者'}</option>
                            <option value="展示・クリエイティブ関係者">{isEnglish ? 'Exhibition or creative professional' : '展示・クリエイティブ関係者'}</option>
                            <option value="その他">{isEnglish ? 'Other' : 'その他'}</option>
                        </select>
                    </div>

                    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.8rem' }}>
                        <label className="body-text">{isEnglish ? '2. Where are you visiting from?' : '2. どちらからお越しですか？'}<span style={{ color: '#ff6b6b', fontSize: '0.8rem', marginLeft: '0.5rem' }}>{isEnglish ? 'Required' : '必須'}</span></label>
                        <select
                            className="glass-input"
                            value={origin}
                            onChange={e => setOrigin(e.target.value)}
                            style={{ padding: '1rem', width: '100%' }}
                        >
                            <option value="" disabled>{isEnglish ? 'Select one' : '選択してください'}</option>
                            {isEnglish && <option value={OVERSEAS}>Outside Japan</option>}
                            {PREFECTURES.filter(pref => pref !== OVERSEAS).map(pref => (
                                <option key={pref} value={pref}>{isEnglish ? `${PREFECTURES_EN[pref]} (Japan)` : pref}</option>
                            ))}
                            {!isEnglish && <option value={OVERSEAS}>{OVERSEAS}</option>}
                        </select>
                        {origin === OVERSEAS && (
                            <select
                                className="glass-input"
                                value={country}
                                onChange={e => setCountry(e.target.value)}
                                aria-label={isEnglish ? 'Country or region' : '国・地域'}
                                style={{ padding: '1rem', width: '100%' }}
                            >
                                <option value="" disabled>{isEnglish ? 'Select your country or region' : '国・地域を選択してください'}</option>
                                {countryOptions.map(({ code, name }) => (
                                    <option key={code} value={code}>{name}</option>
                                ))}
                            </select>
                        )}
                    </div>

                    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.8rem' }}>
                        <label className="body-text">{isEnglish ? '3. How familiar are you with yokai or folklore?' : '3. 「妖怪」や「伝承」にどれくらい馴染みがありますか？'}<span style={{ color: '#ff6b6b', fontSize: '0.8rem', marginLeft: '0.5rem' }}>{isEnglish ? 'Required' : '必須'}</span></label>
                        <div style={{ display: 'flex', justifyContent: 'space-between', gap: '0.5rem' }}>
                            {[1, 2, 3, 4, 5].map(num => (
                                <button
                                    key={num}
                                    type="button"
                                    className={`interactive-button ${familiarity === num ? 'active' : ''}`}
                                    onClick={() => setFamiliarity(num)}
                                    style={{
                                        flex: 1,
                                        padding: '0.8rem',
                                        background: familiarity === num ? 'rgba(255,255,255,0.2)' : 'transparent'
                                    }}
                                >
                                    {num}
                                </button>
                            ))}
                        </div>
                        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.8rem', opacity: 0.6 }}>
                            <span>{isEnglish ? 'Not at all' : '全くない'}</span>
                            <span>{isEnglish ? 'Very familiar' : '非常にある'}</span>
                        </div>
                    </div>

                    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.8rem' }}>
                        <label className="body-text" htmlFor="pre-image">
                            {isEnglish ? '4. When you hear “yokai,” what is the first image or word that comes to mind? (optional)' : '4. 「妖怪」と聞いて、最初に思い浮かぶイメージや言葉を1つだけ教えてください。（任意）'}
                        </label>
                        <input
                            id="pre-image"
                            type="text"
                            className="glass-input"
                            placeholder={isEnglish ? 'For example: scary, kappa, a strange sound...' : '例：怖い、河童、不思議な音...'}
                            value={preImage}
                            onChange={e => setPreImage(e.target.value)}
                            style={{ padding: '1rem', width: '100%' }}
                        />
                    </div>

                    {/* Q5: 年齢 */}
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.8rem' }}>
                        <label className="body-text">{isEnglish ? '5. Age group' : '5. 年齢層'}<span style={{ color: '#ff6b6b', fontSize: '0.8rem', marginLeft: '0.5rem' }}>{isEnglish ? 'Required' : '必須'}</span></label>
                        <select
                            className="glass-input"
                            value={age}
                            onChange={e => setAge(e.target.value)}
                            style={{ padding: '1rem', width: '100%' }}
                        >
                            <option value="" disabled>{isEnglish ? 'Select one' : '選択してください'}</option>
                            <option value="10代">{isEnglish ? 'Under 20' : '10代'}</option>
                            <option value="20代">{isEnglish ? '20s' : '20代'}</option>
                            <option value="30代">{isEnglish ? '30s' : '30代'}</option>
                            <option value="40代">{isEnglish ? '40s' : '40代'}</option>
                            <option value="50代以上">{isEnglish ? '50 or older' : '50代以上'}</option>
                        </select>
                    </div>

                    {/* Q6: 性別 */}
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.8rem' }}>
                        <label className="body-text">{isEnglish ? '6. Gender (optional)' : '6. 性別（任意）'}</label>
                        <select
                            className="glass-input"
                            value={gender}
                            onChange={e => setGender(e.target.value)}
                            style={{ padding: '1rem', width: '100%' }}
                        >
                            <option value="">{isEnglish ? 'Prefer not to say' : '回答しない'}</option>
                            <option value="男性">{isEnglish ? 'Man' : '男性'}</option>
                            <option value="女性">{isEnglish ? 'Woman' : '女性'}</option>
                            <option value="その他">{isEnglish ? 'Other' : 'その他'}</option>
                        </select>
                    </div>

                    {/* Q7: 妖怪の知覚ベースライン (CRITICAL for paper §4.1) */}
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.8rem' }}>
                        <label className="body-text">
                            {isEnglish ? '7. Which description comes closest to what “yokai” means to you?' : '7. 「妖怪」をひとことで表すなら、最も近いものはどれですか？'}
                            <span style={{ color: '#ff6b6b', fontSize: '0.8rem', marginLeft: '0.5rem' }}>{isEnglish ? 'Required' : '必須'}</span>
                        </label>
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                            {YOKAI_PERCEPTION_OPTIONS.map(opt => (
                                <label key={opt.value} style={{ display: 'flex', alignItems: 'center', gap: '0.8rem', cursor: 'pointer' }}>
                                    <input
                                        type="radio"
                                        name="yokai_perception"
                                        value={opt.value}
                                        checked={yokaiPerception === opt.value}
                                        onChange={() => setYokaiPerception(opt.value)}
                                        style={{ width: '1.2rem', height: '1.2rem', accentColor: 'var(--accent)' }}
                                    />
                                    <span className="body-text" style={{ fontSize: '0.9rem' }}>{isEnglish ? ({ character: 'A character from anime or games', scary: 'Something frightening, felt on a dark road or in a dark place', culture: 'A place-bound being from old tales and oral traditions', psychology: 'A name people give to what they cannot explain', spiritual: 'A being connected with shrines, temples, or festivals', none: 'I have not thought much about it' }[opt.value] || opt.label) : opt.label}</span>
                                </label>
                            ))}
                        </div>
                    </div>

                    {/* Q8: 生成AI経験 */}
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.8rem' }}>
                        <label className="body-text">{isEnglish ? '8. How much experience do you have using generative AI (such as ChatGPT or image generators)?' : '8. 生成AI（ChatGPT, 画像生成AIなど）の利用経験はありますか？'}</label>
                        <div style={{ display: 'flex', justifyContent: 'space-between', gap: '0.5rem' }}>
                            {[1, 2, 3, 4, 5].map(num => (
                                <button
                                    key={num}
                                    type="button"
                                    className={`interactive-button ${aiExperience === num ? 'active' : ''}`}
                                    onClick={() => setAiExperience(num)}
                                    style={{
                                        flex: 1,
                                        padding: '0.8rem',
                                        background: aiExperience === num ? 'rgba(255,255,255,0.2)' : 'transparent'
                                    }}
                                >
                                    {num}
                                </button>
                            ))}
                        </div>
                        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.8rem', opacity: 0.6 }}>
                            <span>{isEnglish ? 'None' : '全くない'}</span>
                            <span>{isEnglish ? 'Use it regularly' : '日常的に使う'}</span>
                        </div>
                    </div>

                    {error && <div role="alert" style={{ color: '#ff6b6b', textAlign: 'center' }}>{error}</div>}

                    <button
                        type="submit"
                        className="interactive-button"
                        disabled={isSubmitting}
                        style={{ marginTop: '1rem', padding: '1.2rem', fontSize: '1.1rem' }}
                    >
                        {isSubmitting ? (isEnglish ? 'Saving...' : '処理中...') : (isEnglish ? 'Complete survey' : 'アンケートを完了する')}
                    </button>
                </form>
            </div>
        </div>
    );
}
