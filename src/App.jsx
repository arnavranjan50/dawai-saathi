import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { S, fmtTime, num, timePhrase } from './core/i18n.js';
import { localMedName, toNativeScript } from './core/scriptNames.js';
import { normalize } from './core/text.js';
import { validateExtraction, detectRedFlag, drugById } from './core/safety.js';
import { ALL_DRUGS, searchMedicines, resolveDrug } from './core/fuzzy.js';
import { buildExplanation, medReadback, schedText, durText } from './core/explain.js';
import {
  handleUtterance, parseYesNo, pickOrdinalOrDrug, parseSpokenSchedule,
  parseSpokenTime, detectLang, detectSwitch,
} from './core/assistant.js';
import {
  DISEASE_MAP, getDiseaseById, analyzeStartupSpeech, buildStartupMedItems,
} from './core/startupParser.js';
import { neededMeals, derivePlan, dosesForDay, callScript, dayKey, dayStart, MEAL_DEFAULT_OPTIONS } from './core/schedule.js';
import { createReminderEngine } from './core/reminders.js';
import { makeAdapters } from './adapters/index.js';
import { SAMPLES, DEMO_TRANSCRIPTS, DEMO_YESNO, DEMO_SETUP_CHIPS } from './adapters/demoData.js';
import Camera from './components/Camera.jsx';
import PTT from './components/PTT.jsx';

const KEY = 'dawai-saathi-v2';
const DEFAULT_MEALS = { breakfast: 480, lunch: 780, dinner: 1200 }; // 8:00 AM, 1:00 PM, 8:00 PM
const INIT = {
  profile: null, // { id, name, lang, phone, caregiver, conditions: [] }
  meds: [],
  plan: [],
  meals: DEFAULT_MEALS,
  logs: [],
  statuses: {},
  patients: {}, // saved multi-patient workspaces keyed by normalized name
  settings: {},
};

const PICON = {
  acidity: '🔥', infection: '🦠', fever_pain: '🌡️', pain: '🦵', stomach_pain: '🤰', nerve_pain: '⚡', uric_acid: '🦶',
  nausea: '🤢', allergy: '🤧', cold_cough: '🍵', asthma_allergy: '🫁', bp: '❤️', sugar: '🩸', cholesterol: '🫀',
  heart: '❤️‍🩹', thyroid: '🦋', vitamin_d: '☀️', calcium: '🦴', iron: '🩸', vitamins: '🍊', constipation: '🌿',
  diarrhoea: '💧', liver_care: '🛡️', urine_flow: '🚿', bleeding_control: '🩹', vertigo: '💫', calm_sleep: '🌙',
};
const FOODICON = { before: '🍽️⬅️', after: '🍽️➡️', empty: '⭕🍽️', any: '🍽️' };
const STATUS = { pending: '⏳', calling: '📞', taken: '✅', missed: '❌', past: '—' };
const LOGICON = { call: '📞', taken: '✅', snoozed: '⏰', no_answer: '🔕', missed: '❌', caregiver_alert: '📩', sms: '📩' };
const TOPICS = { empty_stomach: 'khali pet le sakta hoon', when: 'kab lena hai', purpose: 'kis liye hai', missed: 'bhool gaya' };

const CATEGORIES = [
  { id: 'all', icon: '💊', hi: 'सभी दवाइयाँ', kn: 'ಎಲ್ಲಾ ಔಷಧಿಗಳು' },
  { id: 'bp', icon: '❤️', hi: 'बी पी', kn: 'ಬಿಪಿ' },
  { id: 'sugar', icon: '🩸', hi: 'शुगर', kn: 'ಶುಗರ್' },
  { id: 'fever_pain', icon: '🌡️', hi: 'बुखार', kn: 'ಜ್ವರ' },
  { id: 'pain', icon: '🦵', hi: 'दर्द', kn: 'ನೋವು' },
  { id: 'acidity', icon: '🔥', hi: 'एसिडिटी', kn: 'ಆಸಿಡಿಟಿ' },
  { id: 'infection', icon: '🦠', hi: 'इन्फेक्शन', kn: 'ಸೋಂಕು' },
  { id: 'allergy', icon: '🤧', hi: 'एलर्जी', kn: 'ಅಲರ್ಜಿ' },
  { id: 'cold_cough', icon: '🍵', hi: 'खांसी/सर्दी', kn: 'ಕೆಮ್ಮು/ಶೀತ' },
  { id: 'thyroid', icon: '🦋', hi: 'थायराइड', kn: 'ಥೈರಾಯ್ಡ್' },
  { id: 'vitamins', icon: '🍊', hi: 'विटामिन', kn: 'ವಿಟಮಿನ್' },
  { id: 'nerve_pain', icon: '⚡', hi: 'नसों का दर्द', kn: 'ನರ ನೋವು' },
];

const mergeMeds = (old, draft) => {
  if (!draft) return old;
  const keep = old.filter((o) => !draft.some((d) => (d.drugId && d.drugId === o.drugId) || d.name === o.name));
  return [...keep, ...draft];
};

const toLocalDigits = (str, lang) =>
  lang === 'hi'
    ? String(str).replace(/\d/g, (d) => String.fromCharCode(0x0966 + +d))
    : lang === 'kn'
      ? String(str).replace(/\d/g, (d) => String.fromCharCode(0x0ce6 + +d))
      : String(str);

export default function App() {
  const [st, setSt] = useState(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(KEY) || '{}');
      delete saved.offset;
      return { ...INIT, ...saved, patients: saved.patients || {} };
    } catch {
      return INIT;
    }
  });

  // Sync active patient workspace into st.patients automatically whenever meds/plan/profile update
  useEffect(() => {
    const toSave = { ...st };
    if (st.profile?.id) {
      toSave.patients = {
        ...st.patients,
        [st.profile.id]: {
          profile: st.profile,
          meds: st.meds,
          plan: st.plan,
          meals: st.meals,
          logs: st.logs,
          statuses: st.statuses,
        },
      };
    }
    localStorage.setItem(KEY, JSON.stringify(toSave));
  }, [st]);

  const up = useCallback((p) => setSt((s) => ({ ...s, ...(typeof p === 'function' ? p(s) : p) })), []);
  const lang = st.profile?.lang || 'hi';
  const T = S[lang];
  const ad = useMemo(() => makeAdapters(st.settings), [st.settings]);
  const say = useCallback((arr, l, opts) => ad.tts.speakSequence(arr, l || lang, opts), [ad, lang]);

  const [audioBlocked, setAudioBlocked] = useState(false);
  const [ttsState, setTtsState] = useState({ speaking: false, text: '' });
  useEffect(() => ad.tts.onBlockedChange?.(setAudioBlocked), [ad]);
  useEffect(() => ad.tts.subscribe?.(setTtsState), [ad]);

  const [screen, setScreen] = useState('startup');
  const go = useCallback((next, pushHist = true) => {
    ad.tts.cancel();
    navigator.vibrate?.(12);
    setScreen(next);
    if (pushHist && typeof window !== 'undefined') {
      try { window.history.pushState({ screen: next }, ''); } catch { /* ignore */ }
    }
  }, [ad]);

  // Native Android hardware Back button / mobile swipe-back support
  useEffect(() => {
    const onPop = (e) => {
      const target = e.state?.screen || (stRef.current.profile ? 'home' : 'startup');
      ad.tts.cancel();
      setScreen(target);
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, [ad]);

  // PWA / WebAPK native install prompt + mobile phone HTTPS QR sheet
  const [installPrompt, setInstallPrompt] = useState(null);
  const [showInstallSheet, setShowInstallSheet] = useState(false);
  const [lanInfo, setLanInfo] = useState({ ips: [], wifiIp: '', tunnelUrl: '' });
  useEffect(() => {
    const handler = (e) => { e.preventDefault(); setInstallPrompt(e); };
    window.addEventListener('beforeinstallprompt', handler);
    const pollLan = () => {
      fetch('/api/lan')
        .then((r) => (r.ok ? r.json() : null))
        .then((j) => j && setLanInfo(j))
        .catch(() => {});
    };
    pollLan();
    const id = setInterval(() => {
      if (!lanInfo.tunnelUrl || showInstallSheet) pollLan();
    }, 2500);
    return () => {
      clearInterval(id);
      window.removeEventListener('beforeinstallprompt', handler);
    };
  }, [showInstallSheet, lanInfo.tunnelUrl]);

  const triggerInstallApp = async () => {
    if (installPrompt) {
      installPrompt.prompt();
      await installPrompt.userChoice.catch(() => {});
      setInstallPrompt(null);
    } else {
      setShowInstallSheet(true);
    }
  };

  const [red, setRed] = useState(null);
  const [toast, setToast] = useState(null);
  const [calls, setCalls] = useState([]);
  const [draft, setDraft] = useState(null);
  const [editIdx, setEditIdx] = useState(0);
  const [pendingMeals, setPendingMeals] = useState(null);
  const [, setTick] = useState(0);

  const stRef = useRef(st); stRef.current = st;
  const now = useCallback(() => Date.now(), []);
  const engine = useRef(null);

  // Dynamic visual theme accent configured from the patient's primary disease/condition!
  const primaryDisease = getDiseaseById(st.profile?.conditions?.[0]);
  useEffect(() => {
    document.documentElement.style.setProperty('--patient-accent', primaryDisease?.theme || '#084c44');
  }, [primaryDisease]);

  const addLog = useCallback((l) => up((s) => ({
    logs: [l, ...s.logs].slice(0, 200),
    statuses: l.type === 'taken' || l.type === 'missed' ? { ...s.statuses, [l.doseId]: l.type } : s.statuses,
  })), [up]);

  const redFlag = useCallback((l) => { ad.tts.cancel(); const L = l || lang; setRed(L); ad.tts.speakSequence([S[L].redFlag], L, { force: true }); }, [ad, lang]);

  // ----- Reminder engine -----
  const loadDays = useCallback(() => {
    const e = engine.current, s = stRef.current; if (!e || !s.plan?.length) return;
    const n = now();
    const list = [...dosesForDay(s.plan, s.meds, n), ...dosesForDay(s.plan, s.meds, n + 86400000)];
    const statuses = {};
    list.forEach((d) => { statuses[d.id] = s.statuses[d.id] || (d.at < n - 3600000 ? 'past' : undefined); });
    e.load(list, statuses);
  }, [now]);

  useEffect(() => {
    if (!st.profile) return;
    const e = createReminderEngine({
      threshold: 2,
      onLog: addLog,
      onCall: (d) => {
        const s = stRef.current;
        if (ad.telephony.simulated) setCalls((q) => [...q, d]);
        else ad.telephony.placeCall({ to: s.profile.phone, script: callScript(d, s.profile, lang), lang }).then((r) => e.result(d.id, r, now()));
      },
      onCaregiverAlert: ({ dose }) => {
        const s = stRef.current;
        const names = dose.items.map((i) => localMedName(i, lang)).join(', ');
        const body = S[lang].sms(s.profile.name, S[lang].slot[dose.slot], names);
        if (s.profile.caregiver) ad.sms.send({ to: s.profile.caregiver, body });
        setToast(`📩 SMS → ${s.profile.caregiver || '(caregiver not set)'}: ${body}`);
        addLog({ type: 'sms', at: now(), body });
      },
    });
    engine.current = e; loadDays();
  }, [st.plan, st.meds, st.profile, ad, lang]); // eslint-disable-line

  useEffect(() => {
    const id = setInterval(() => { loadDays(); engine.current?.tick(now()); setTick((t) => t + 1); }, 1000);
    return () => clearInterval(id);
  }, [loadDays, now]);

  const simulateCallNow = () => {
    const liveMs = Date.now();
    const dNow = new Date(liveMs);
    const liveMin = dNow.getHours() * 60 + dNow.getMinutes();
    const liveSlot = dNow.getHours() < 12 ? 'morning' : dNow.getHours() < 17 ? 'afternoon' : 'night';
    const e = engine.current;
    if (!e) return;

    loadDays();
    const pendingList = e.list().filter((d) => d.status === 'pending').sort((a, b) => a.nextAt - b.nextAt);
    if (pendingList.length > 0) {
      const target = pendingList[0];
      target.nextAt = liveMs;
      target.liveSimulatedAt = liveMs;
      target.liveMinutes = liveMin;
      target.liveSlot = liveSlot;
      e.tick(liveMs);
      setTick((t) => t + 1);
      return;
    }

    const fallbackItems = st.meds.length
      ? st.meds.slice(0, 2).map((m) => ({ medId: m.id, name: m.name, drugId: m.drugId, qty: m.qty || 1, form: m.form, food: m.food }))
      : [{ medId: 'demo', name: 'Paracetamol', drugId: 'paracetamol', qty: 1, form: 'tablet', food: 'after' }];
    const liveDose = {
      id: `live-${liveMs}`,
      at: liveMs,
      slot: liveSlot,
      minutes: liveMin,
      liveSimulatedAt: liveMs,
      liveMinutes: liveMin,
      liveSlot,
      items: fallbackItems,
    };
    e.load([liveDose]);
    e.tick(liveMs);
    setTick((t) => t + 1);
  };

  const markDoseTakenDirect = (dose) => {
    addLog({ type: 'taken', doseId: dose.id, at: now(), items: dose.items });
    const e = engine.current;
    const d = e?.get(dose.id);
    if (d) d.status = 'taken';
    say([T.callTaken], lang, { force: true });
  };

  const finishCall = (r) => { const d = calls[0]; if (d) engine.current?.result(d.id, r, now()); setCalls((q) => q.slice(1)); };

  const gate = (r, onNoise, curLang = lang) => {
    const alts = r?.transcripts || [];
    for (const a of alts) if (detectRedFlag(a.text || '')) { redFlag(detectLang(a.text) || curLang); return null; }
    const top = alts[0];
    if (!top || !normalize(top.text) || (top.confidence ?? 0) < 0.15) {
      if (r?.fromLiveMic && !r?.noisy) return null;
      say([S[curLang].noise], curLang);
      onNoise && onNoise();
      return null;
    }
    return top.text;
  };

  const loadSavedPatient = (patId) => {
    const ws = st.patients[patId];
    if (!ws) return;
    up({
      profile: ws.profile,
      meds: ws.meds || [],
      plan: ws.plan || [],
      meals: ws.meals || DEFAULT_MEALS,
      logs: ws.logs || [],
      statuses: ws.statuses || {},
    });
    ad.tts.cancel();
    setScreen('home');
    const L = ws.profile.lang || 'hi';
    const welcome = L === 'kn'
      ? `ಸ್ವಾಗತ ${ws.profile.name} ಅವರೇ! ನಿಮ್ಮ ಔಷಧಿ ಪುಟ ತೆರೆದಿದೆ.`
      : `स्वागत है ${ws.profile.name} जी! आपकी दवाई और समय-सारणी लोड हो गई है।`;
    setTimeout(() => ad.tts.speakSequence([welcome], L, { force: true }), 80);
  };

  const startAddDrug = (drug) => {
    const newMed = {
      id: `m${Date.now().toString(36)}`,
      drugId: drug.id,
      name: drug.generic,
      printedName: drug.brands[0] || drug.generic,
      strength: '',
      form: 'tablet',
      slots: { morning: false, afternoon: false, night: false },
      hs: false,
      sos: false,
      qty: 1,
      food: drug.food || 'after',
      durationDays: null,
      ongoing: true,
      raw: { frequency: '', duration: '', notes: '' },
      matchConfidence: 1,
      status: 'unclear',
    };
    setDraft([newMed]);
    setEditIdx(0);
    go('correct');
  };

  const ctx = {
    st, up, T, lang, ad, say, go, screen, now, simulateCallNow, redFlag, gate,
    draft, setDraft, editIdx, setEditIdx, pendingMeals, setPendingMeals,
    setToast, audioBlocked, markDoseTakenDirect, startAddDrug, loadSavedPatient,
  };
  const todays = engine.current ? engine.current.list().filter((d) => dayKey(d.at) === dayKey(now())) : [];

  useEffect(() => { if (toast) { const t = setTimeout(() => setToast(null), 9000); return () => clearTimeout(t); } }, [toast]);

  const showNav = st.profile && screen !== 'startup';
  const statusClock = new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: false });
  const wifiUrl = lanInfo.wifiIp ? `http://${lanInfo.wifiIp}:${location.port || '5173'}/` : '';
  const isPublicHttps = location.protocol === 'https:' && !/^(localhost|127\.0\.0\.1)$/i.test(location.hostname);
  const phoneShareUrl = lanInfo.tunnelUrl || (isPublicHttps ? location.origin : '') || wifiUrl || location.href;

  return (
    <div className="mobile-stage">
      <button type="button" className="desktop-install-pill" onClick={() => setShowInstallSheet(true)}>
        📲 {lang === 'kn' ? 'ಫೋನ್ ಆ್ಯಪ್ ಇನ್‌ಸ್ಟಾಲ್ / QR' : 'मोबाइल ऐप फ़ोन में खोलें / इंस्टॉल करें'}
      </button>

      <div className="mobile-device-frame">
        {/* Native Mobile Status Bar */}
        <div className="mobile-status-bar">
          <span>{statusClock}</span>
          <span className="mobile-notch" />
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            <span onClick={triggerInstallApp} style={{ cursor: 'pointer' }} title="Install Mobile App">📲</span>
            <span>5G</span>
            <span>🔋</span>
          </span>
        </div>

        {/* Scrollable Mobile Screen Content */}
        <div className="mobile-screen-scroll">
          {st.profile && screen !== 'startup' && (
            <div className="app-header" style={{ marginBottom: 12 }}>
              <div className="brand-row" onClick={() => go('home')} style={{ cursor: 'pointer' }}>
                <div className="brand-orb">{primaryDisease?.icon || '💊'}</div>
                <div>
                  <div style={{ fontSize: 20, fontWeight: 800 }}>
                    {toNativeScript(st.profile.name, lang)} {lang === 'hi' ? 'जी' : 'ಅವರೇ'}
                  </div>
                  <div className="brand-sub">
                    {(st.profile.conditions || []).map((cid) => {
                      const cd = getDiseaseById(cid);
                      return cd ? (lang === 'kn' ? cd.kn : cd.hi) : '';
                    }).filter(Boolean).join(' · ') || (lang === 'kn' ? 'ದವಾಯಿ ಸಾಥಿ' : 'दवाई साथी')}
                  </div>
                </div>
              </div>
              <div className="row" style={{ gap: 5 }}>
                <button className="lang-pill" onClick={() => go('startup')} title="Switch Patient">
                  👥
                </button>
                <button
                  className="lang-pill"
                  onClick={() => {
                    const nl = lang === 'hi' ? 'kn' : 'hi';
                    up({ profile: { ...st.profile, lang: nl, name: toNativeScript(st.profile.name, nl) } });
                    ad.tts.speakSequence([S[nl].label], nl, { force: true });
                  }}
                >
                  {lang === 'hi' ? 'ಕನ್ನಡ' : 'हिन्दी'}
                </button>
                <button className="lang-pill" onClick={() => go('settings')} aria-label="Settings">⚙️</button>
              </div>
            </div>
          )}

          {ttsState.speaking && (
            <div className="speaking-bar" style={{ marginBottom: 12 }}>
              <div style={{ display: 'flex', alignItems: 'center', overflow: 'hidden' }}>
                <span className="speak-dots"><i /><i /><i /></span>
                <span style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                  {lang === 'kn' ? 'ಮಾತನಾಡುತ್ತಿದೆ…' : 'दवाई साथी बोल रहा है…'}
                </span>
              </div>
              <button type="button" onClick={() => ad.tts.cancel()}>
                ⏹️ {lang === 'kn' ? 'ನಿಲ್ಲಿಸಿ' : 'रोकें'}
              </button>
            </div>
          )}

          {audioBlocked && (
            <button className="unlock-audio" style={{ marginBottom: 12 }} onClick={() => say([S[lang].disclaimer], lang, { force: true })}>
              {T.ui.tapAudio}
            </button>
          )}

          {screen === 'startup' && <StartupScreen ctx={ctx} onOpenInstall={() => setShowInstallSheet(true)} hasPrompt={!!installPrompt} onPromptInstall={triggerInstallApp} />}
          {screen === 'home' && st.profile && <Home ctx={ctx} doses={todays} />}
          {screen === 'scheduler' && st.profile && <Scheduler ctx={ctx} doses={todays} />}
          {screen === 'explore' && st.profile && <Explorer ctx={ctx} />}
          {screen === 'scan' && <Scan ctx={ctx} />}
          {screen === 'review' && draft && <Review ctx={ctx} />}
          {screen === 'correct' && draft && <Correct ctx={ctx} />}
          {screen === 'meals' && <Meals ctx={ctx} />}
          {screen === 'plan' && <Plan ctx={ctx} />}
          {screen === 'ask' && <Ask ctx={ctx} />}
          {screen === 'settings' && <Settings ctx={ctx} onOpenInstall={() => setShowInstallSheet(true)} />}
        </div>

        {/* Docked Mobile Bottom Tab Bar */}
        {showNav && (
          <div className="bottom-shell">
            <div className="bottom-inner">
              <div className="time-strip">
                <span>
                  🟢 {new Date().toLocaleDateString(lang === 'kn' ? 'kn-IN' : 'hi-IN', { day: 'numeric', month: 'short' })} · {new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
                </span>
                <button className="primary" onClick={simulateCallNow} disabled={calls.length > 0}>
                  📞 {lang === 'kn' ? 'ಕರೆ ಪರೀಕ್ಷೆ' : 'कॉल टेस्ट'}
                </button>
              </div>
              <div className="nav-tabs">
                {[
                  ['home', '🏠', lang === 'kn' ? 'ಮುಖಪುಟ' : 'होम'],
                  ['scheduler', '📅', lang === 'kn' ? 'ವೇಳಾಪಟ್ಟಿ' : 'समय-सारणी'],
                  ['scan', '📷', lang === 'kn' ? 'ಸ್ಕ್ಯಾನ್' : 'स्कैन'],
                  ['ask', '🎤', lang === 'kn' ? 'ಕೇಳಿ' : 'पूछें'],
                  ['explore', '💊', lang === 'kn' ? 'ಔಷಧಿ' : 'खोजें'],
                ].map(([id, ico, lbl]) => (
                  <button key={id} className={'nav-tab' + (screen === id ? ' active' : '')} onClick={() => go(id)}>
                    <span className="nav-ico">{ico}</span>
                    <span>{lbl}</span>
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* Mobile Overlays inside Phone Viewport */}
        {calls[0] && st.profile && <CallScreen key={calls[0].id + calls[0].attempts} dose={calls[0]} ctx={ctx} onResult={finishCall} />}
        {red && (
          <div className="overlay red">
            <div style={{ fontSize: 72, textAlign: 'center' }}>🚨</div>
            <div style={{ fontSize: 26, fontWeight: 800 }}>{S[red].redFlag}</div>
            <a className="call108" href="tel:108">📞 {S[red].call108}</a>
            <button onClick={() => setRed(null)}>{S[red].ui.back}</button>
          </div>
        )}
        {showInstallSheet && (
          <div className="overlay" style={{ background: 'rgba(8, 38, 34, 0.96)', color: '#fff', textAlign: 'center' }}>
            <div style={{ fontSize: 48 }}>📲</div>
            <h1 style={{ margin: 0 }}>{lang === 'kn' ? 'ಮೊಬೈಲ್ ಆ್ಯಪ್ ಇನ್‌ಸ್ಟಾಲ್' : 'मोबाइल ऐप इंस्टॉल करें'}</h1>
            {installPrompt && (
              <button className="yes" style={{ maxHeight: 78 }} onClick={triggerInstallApp}>
                📲 {lang === 'kn' ? 'ಈಗಲೇ ಆ್ಯಪ್ ಇನ್‌ಸ್ಟಾಲ್ ಮಾಡಿ' : 'अभी फ़ोन पर ऐप इंस्टॉल करें'}
              </button>
            )}
            <div className="card" style={{ color: '#0f172a', textAlign: 'center' }}>
              <div style={{ fontWeight: 800, marginBottom: 6 }}>
                📷 {lang === 'kn' ? 'ಫೋನ್ ಕ್ಯಾಮೆರಾದಿಂದ QR ಸ್ಕ್ಯಾನ್ ಮಾಡಿ' : 'फ़ोन कैमरे से QR स्कैन करें'}
              </div>
              <div style={{ marginBottom: 8 }}>
                {lanInfo.tunnelUrl ? (
                  <span className="pill-tag">🔒 HTTPS ग्लोबल लिंक तैयार (Wi-Fi और 5G दोनों पर चलेगा)</span>
                ) : (
                  <span className="pill-tag food">⏳ सुरक्षित HTTPS लिंक बन रहा है… (3 सेकंड रुकें)</span>
                )}
              </div>
              <img
                src={`https://api.qrserver.com/v1/create-qr-code/?size=200x200&data=${encodeURIComponent(phoneShareUrl)}`}
                width={185}
                height={185}
                alt="Mobile QR"
                style={{ borderRadius: 12, border: '2px solid #e2e8f0' }}
              />
              <div style={{ fontSize: 14, fontWeight: 700, marginTop: 8, wordBreak: 'break-all', color: '#0d6e63' }}>
                {phoneShareUrl}
              </div>
              {lanInfo.tunnelUrl && wifiUrl && (
                <div className="muted" style={{ fontSize: 12, marginTop: 4 }}>
                  Wi-Fi LAN: {wifiUrl}
                </div>
              )}
              <div className="muted" style={{ fontSize: 13, marginTop: 8 }}>
                {lang === 'kn'
                  ? 'ಫೋನ್‌ನಲ್ಲಿ ಈ ಲಿಂಕ್ ತೆರೆದ ನಂತರ Chrome ಮೆನು (⋮) → "Install app" ಒತ್ತಿ.'
                  : 'फ़ोन पर लिंक खुलने के बाद Chrome मेनू (⋮) → "Install app" दबाएँ।'}
              </div>
            </div>
            <button onClick={() => setShowInstallSheet(false)}>{T.ui.back}</button>
          </div>
        )}
        {toast && <div className="toast" onClick={() => setToast(null)}>{toast}</div>}
      </div>
    </div>
  );
}

const Back = ({ ctx, to = 'home' }) => <div className="topbar"><button onClick={() => ctx.go(to)}>{ctx.T.ui.back}</button></div>;

// ============================================================================
// VOICE-FIRST STARTUP SCREEN:
// Asks in native language for: 1) Patient Name -> 2) Disease/Condition -> 3) Medicine Name(s),
// then configures the ENTIRE app (theme, care guidance, native-script scheduler, explorer, follow-ups) for that patient!
// ============================================================================
function StartupScreen({ ctx }) {
  const [uiLang, setUiLang] = useState(ctx.st.profile?.lang || 'hi');
  const [step, setStep] = useState('name'); // 'name' | 'disease' | 'medicine'
  const [patientName, setPatientName] = useState('');
  const [conditions, setConditions] = useState([]);
  const [selectedDrugs, setSelectedDrugs] = useState([]);
  const [spokenTimingText, setSpokenTimingText] = useState('');

  const T = S[uiLang];
  const sayL = useCallback((arr, l = uiLang, opts) => ctx.ad.tts.speakSequence(arr, l, opts), [ctx.ad, uiLang]);

  const savedPatients = Object.values(ctx.st.patients || {});

  const promptForStep = useCallback((s, l = uiLang, nm = patientName) => {
    if (s === 'name') {
      return l === 'kn'
        ? `${S.kn.disclaimer} ಪ್ರಾರಂಭಿಸಲು ದಯವಿಟ್ಟು ರೋಗಿಯ ಹೆಸರು ಹೇಳಿ.`
        : `${S.hi.disclaimer} शुरू करने के लिए मरीज़ का नाम बोलिए।`;
    }
    if (s === 'disease') {
      return l === 'kn'
        ? `ನಮಸ್ಕಾರ ${nm} ಅವರೇ! ನಿಮಗೆ ಏನು ತೊಂದರೆ ಅಥವಾ ಕಾಯಿಲೆ ಇದೆ? ಉದಾಹರಣೆಗೆ ಬಿಪಿ, ಶುಗರ್, ಜ್ವರ, ಆಸಿಡಿಟಿ ಅಥವಾ ಥೈರಾಯ್ಡ್ — ನಿಮ್ಮ ಭಾಷೆಯಲ್ಲೇ ಹೇಳಿ.`
        : `नमस्ते ${nm} जी! आपको क्या तकलीफ़ या बीमारी है? जैसे बी पी, शुगर, बुखार, एसिडिटी या थायराइड — अपनी भाषा में बोलिए।`;
    }
    return l === 'kn'
      ? `${nm} ಅವರೇ, ವೈದ್ಯರು ಯಾವ ಔಷಧಿ ಕೊಟ್ಟಿದ್ದಾರೆ ಮತ್ತು ಯಾವಾಗ ತೆಗೆದುಕೊಳ್ಳುತ್ತೀರಿ? ಹೆಸರು ಹೇಳಿ.`
      : `${nm} जी, डॉक्टर ने कौन-सी दवाई दी है और कब लेते हैं? अपनी भाषा में दवाई का नाम बोलिए।`;
  }, [uiLang, patientName]);

  useEffect(() => {
    sayL([promptForStep(step, uiLang, patientName)], uiLang);
  }, [step, uiLang]); // eslint-disable-line

  const launchConfiguredApp = (finalName, finalLang, finalConds, finalDrugs, timingHint = '') => {
    const patKey = normalize(finalName) || `p-${Date.now()}`;
    const startMs = dayStart(Date.now());
    const meds = buildStartupMedItems(finalDrugs, timingHint || spokenTimingText, startMs);
    const meals = DEFAULT_MEALS;
    const plan = derivePlan(meds, meals);
    const profile = {
      id: patKey,
      lang: finalLang,
      name: toNativeScript(finalName, finalLang),
      phone: '+919876543210',
      caregiver: '',
      conditions: finalConds,
    };

    ctx.up({
      profile,
      meds,
      plan,
      meals,
      logs: [],
      statuses: {},
    });

    ctx.ad.tts.cancel();
    ctx.go('home');

    const medNamesNative = meds.map((m) => localMedName(m, finalLang)).join(S[finalLang].and);
    const condNamesNative = finalConds
      .map((cid) => getDiseaseById(cid))
      .filter(Boolean)
      .map((d) => (finalLang === 'kn' ? d.kn : d.hi))
      .join(S[finalLang].and);

    const summary = finalLang === 'kn'
      ? `${profile.name} ಅವರೇ, ${condNamesNative ? condNamesNative + 'ಗಾಗಿ ' : ''}${medNamesNative ? medNamesNative + ' ' : ''}ನಿಮ್ಮ ಸಂಪೂರ್ಣ ಔಷಧಿ ವೇಳಾಪಟ್ಟಿ ಸಿದ್ಧವಾಗಿದೆ.`
      : `${profile.name} जी, ${condNamesNative ? condNamesNative + ' के लिए ' : ''}${medNamesNative ? medNamesNative + ' की ' : ''}आपकी पूरी समय-सारणी और पेज तैयार है।`;

    setTimeout(() => ctx.ad.tts.speakSequence([summary], finalLang, { force: true }), 90);
  };

  const onVoice = (r) => {
    const raw = r?.transcripts?.[0]?.text?.trim() || '';
    if (!raw) return;

    const sw = detectSwitch(raw);
    if (sw) { setUiLang(sw); return; }

    const parsed = analyzeStartupSpeech(raw, uiLang);
    if (parsed.redFlag) return ctx.redFlag(parsed.lang);

    // Auto-adapt native language if user spoke in Kannada or Hindi script
    const activeLang = parsed.lang || uiLang;
    if (activeLang !== uiLang) setUiLang(activeLang);

    if (step === 'name') {
      const nm = parsed.name;
      if (!nm) return sayL([promptForStep('name', activeLang)], activeLang, { force: true });

      // Check if an existing saved patient matches the spoken name!
      const matchSaved = savedPatients.find(
        (ws) => normalize(ws.profile.name) === normalize(nm) || normalize(toNativeScript(nm, ws.profile.lang)) === normalize(ws.profile.name),
      );
      if (matchSaved && !parsed.diseases.length && !parsed.drugs.length) {
        ctx.loadSavedPatient(matchSaved.profile.id);
        return;
      }

      const nativeNm = toNativeScript(nm, activeLang);
      setPatientName(nativeNm);

      // If user spoke name + disease + medicine all in one sentence, configure immediately!
      if (parsed.drugs.length > 0) {
        launchConfiguredApp(nativeNm, activeLang, parsed.diseases, parsed.drugs, raw);
        return;
      }
      if (parsed.diseases.length > 0) {
        setConditions(parsed.diseases);
        setStep('medicine');
        return;
      }
      setStep('disease');
      return;
    }

    if (step === 'disease') {
      const nextConds = [...new Set([...conditions, ...parsed.diseases])];
      if (parsed.drugs.length > 0) {
        launchConfiguredApp(patientName, activeLang, nextConds, parsed.drugs, raw);
        return;
      }
      if (!nextConds.length) {
        return sayL([promptForStep('disease', activeLang, patientName)], activeLang, { force: true });
      }
      setConditions(nextConds);
      setStep('medicine');
      return;
    }

    if (step === 'medicine') {
      const nextDrugs = [...selectedDrugs];
      for (const d of parsed.drugs) {
        if (!nextDrugs.some((x) => x.id === d.id)) nextDrugs.push(d);
      }
      const nextConds = [...new Set([...conditions, ...parsed.diseases])];
      if (nextDrugs.length > 0) {
        launchConfiguredApp(patientName, activeLang, nextConds, nextDrugs, raw);
        return;
      }
      // If user said "हाँ / शुरू करें" after already selecting drugs
      if (selectedDrugs.length > 0 && parseYesNo(raw) === 'yes') {
        launchConfiguredApp(patientName, activeLang, conditions, selectedDrugs, spokenTimingText);
        return;
      }
      return sayL([promptForStep('medicine', activeLang, patientName)], activeLang, { force: true });
    }
  };

  // Condition-matched medicines from our 120+ Indian dataset (rendered in native Hindi/Kannada script!)
  const suggestedMedsForDisease = useMemo(() => {
    if (!conditions.length) return ALL_DRUGS.slice(0, 8);
    const matching = ALL_DRUGS.filter((d) => conditions.includes(d.purpose));
    return (matching.length ? matching : ALL_DRUGS).slice(0, 10);
  }, [conditions]);

  const toggleCondition = (cid) => {
    setConditions((prev) => (prev.includes(cid) ? prev.filter((x) => x !== cid) : [...prev, cid]));
  };

  const toggleDrug = (drug) => {
    setSelectedDrugs((prev) => (prev.some((x) => x.id === drug.id) ? prev.filter((x) => x.id !== drug.id) : [...prev, drug]));
  };

  const demoChips = step === 'name'
    ? DEMO_SETUP_CHIPS.name
    : step === 'disease'
      ? DEMO_SETUP_CHIPS.disease
      : DEMO_SETUP_CHIPS.medicine;

  return (
    <div className="col" style={{ paddingTop: 6 }}>
      <div className="startup-hero col">
        <div className="row" style={{ justifyContent: 'space-between' }}>
          <div className="brand-row">
            <div className="brand-orb">💊</div>
            <div>
              <div style={{ fontSize: 23, fontWeight: 800 }}>
                {uiLang === 'kn' ? 'ದವಾಯಿ ಸಾಥಿ' : 'दवाई साथी'}
              </div>
              <div className="brand-sub">
                {uiLang === 'kn' ? 'ಧ್ವನಿ ಆಧಾರಿತ ವೈಯಕ್ತಿಕ ಔಷಧಿ ಸಹಾಯಕ' : 'आवाज़ से चलने वाला व्यक्तिगत दवाई सहायक'}
              </div>
            </div>
          </div>
          {ctx.st.profile && (
            <button className="lang-pill" onClick={() => ctx.go('home')}>
              ✖️
            </button>
          )}
        </div>

        <div style={{ fontSize: 15, background: 'rgba(0,0,0,0.2)', padding: '8px 12px', borderRadius: 12 }}>
          🛡️ {T.disclaimer}
        </div>

        <div className="row">
          {['hi', 'kn'].map((l) => (
            <button
              key={l}
              className="lang-pill"
              style={{
                flex: 1,
                background: uiLang === l ? '#fff' : 'rgba(255,255,255,0.16)',
                color: uiLang === l ? '#084c44' : '#fff',
                fontWeight: 800,
              }}
              onClick={() => setUiLang(l)}
            >
              🌐 {S[l].label}
            </button>
          ))}
        </div>

        {/* Live 3-slot configuration progress */}
        <div className="startup-summary-grid">
          <div className={'startup-slot-box' + (step === 'name' ? ' active' : '')} onClick={() => setStep('name')}>
            <div style={{ fontSize: 13, opacity: 0.85 }}>1 · {uiLang === 'kn' ? 'ರೋಗಿ' : 'मरीज़'}</div>
            <div style={{ fontWeight: 800, fontSize: 16, marginTop: 2 }}>
              {patientName ? `👤 ${patientName}` : (uiLang === 'kn' ? 'ಹೆಸರು ಹೇಳಿ…' : 'नाम बोलिए…')}
            </div>
          </div>
          <div
            className={'startup-slot-box' + (step === 'disease' ? ' active' : '')}
            onClick={() => patientName && setStep('disease')}
          >
            <div style={{ fontSize: 13, opacity: 0.85 }}>2 · {uiLang === 'kn' ? 'ಕಾಯಿಲೆ' : 'तकलीफ़'}</div>
            <div style={{ fontWeight: 800, fontSize: 15, marginTop: 2 }}>
              {conditions.length
                ? conditions.map((c) => getDiseaseById(c)?.icon).join(' ') + ` (${toLocalDigits(conditions.length, uiLang)})`
                : (uiLang === 'kn' ? 'ತೊಂದರೆ ಹೇಳಿ…' : 'बीमारी बोलिए…')}
            </div>
          </div>
          <div
            className={'startup-slot-box' + (step === 'medicine' ? ' active' : '')}
            onClick={() => patientName && setStep('medicine')}
          >
            <div style={{ fontSize: 13, opacity: 0.85 }}>3 · {uiLang === 'kn' ? 'ಔಷಧಿ' : 'दवाई'}</div>
            <div style={{ fontWeight: 800, fontSize: 15, marginTop: 2 }}>
              {selectedDrugs.length
                ? `💊 ${toLocalDigits(selectedDrugs.length, uiLang)}`
                : (uiLang === 'kn' ? 'ಔಷಧಿ ಹೇಳಿ…' : 'दवाई बोलिए…')}
            </div>
          </div>
        </div>
      </div>

      {/* Current spoken prompt */}
      <div className="say" onClick={() => sayL([promptForStep(step, uiLang, patientName)], uiLang, { force: true })} style={{ cursor: 'pointer' }}>
        🔊 {promptForStep(step, uiLang, patientName)}
      </div>

      {/* Main voice input */}
      <PTT ad={ctx.ad} lang={uiLang} T={T} onResult={onVoice} demoChips={ctx.ad.demo ? demoChips : []} />

      {/* Step 2 visual native-language condition selector */}
      {step === 'disease' && (
        <div className="card col">
          <div className="muted" style={{ fontWeight: 700 }}>
            {uiLang === 'kn' ? 'ಅಥವಾ ನಿಮ್ಮ ತೊಂದರೆಯನ್ನು ಆರಿಸಿ:' : 'या अपनी तकलीफ़ / बीमारी चुनें:'}
          </div>
          <div className="chips">
            {DISEASE_MAP.map((d) => {
              const on = conditions.includes(d.id);
              return (
                <button
                  key={d.id}
                  className="chip"
                  style={on ? { background: d.theme, color: '#fff', borderColor: d.theme } : undefined}
                  onClick={() => toggleCondition(d.id)}
                >
                  {d.icon} {uiLang === 'kn' ? d.kn : d.hi}
                </button>
              );
            })}
          </div>
          {conditions.length > 0 && (
            <button className="primary" onClick={() => setStep('medicine')}>
              ➡️ {uiLang === 'kn' ? 'ಮುಂದೆ: ಔಷಧಿ ಹೇಳಿ' : 'आगे बढ़ें: दवाई बताएँ'}
            </button>
          )}
        </div>
      )}

      {/* Step 3 condition-tailored native-language medicine picker + instant launch */}
      {step === 'medicine' && (
        <div className="card col">
          <div className="muted" style={{ fontWeight: 700 }}>
            {uiLang === 'kn'
              ? 'ವೈದ್ಯರು ಕೊಟ್ಟ ಔಷಧಿ ಹೇಳಿ ಅಥವಾ ಕೆಳಗೆ ಆರಿಸಿ:'
              : 'डॉक्टर की दी हुई दवाई बोलिए या नीचे से चुनें:'}
          </div>
          <div className="chips">
            {suggestedMedsForDisease.map((d) => {
              const on = selectedDrugs.some((x) => x.id === d.id);
              return (
                <button
                  key={d.id}
                  className="chip"
                  style={on ? { background: '#0d6e63', color: '#fff', borderColor: '#0d6e63' } : undefined}
                  onClick={() => toggleDrug(d)}
                >
                  💊 {localMedName(d, uiLang)}
                </button>
              );
            })}
          </div>

          <div className="row">
            <button
              className="yes"
              disabled={!selectedDrugs.length}
              onClick={() => launchConfiguredApp(patientName, uiLang, conditions, selectedDrugs, spokenTimingText)}
            >
              ✅ {uiLang === 'kn' ? `${patientName} ಪುಟ ಪ್ರಾರಂಭಿಸಿ` : `${patientName} जी का पेज खोलें`}
            </button>
          </div>
          <button
            onClick={() => launchConfiguredApp(patientName, uiLang, conditions, [], '')}
          >
            📷 {uiLang === 'kn' ? 'ನೇರವಾಗಿ ಚೀಟಿ ಸ್ಕ್ಯಾನ್ ಮಾಡಿ' : 'दवाई नाम नहीं पता — सीधे पर्ची स्कैन करें'}
          </button>
        </div>
      )}

      {/* Saved Patients Switcher (loads the entire app for any saved patient in 1 tap!) */}
      {savedPatients.length > 0 && (
        <div className="card col">
          <h2>👥 {uiLang === 'kn' ? 'ಮೊದಲೇ ಉಳಿಸಿದ ರೋಗಿಗಳು' : 'पहले से सेव किए गए मरीज़'}</h2>
          {savedPatients.map((ws) => (
            <div key={ws.profile.id} className="patient-chip-card" onClick={() => ctx.loadSavedPatient(ws.profile.id)}>
              <div>
                <div style={{ fontSize: 20, fontWeight: 800 }}>
                  👤 {ws.profile.name} <span className="muted">({S[ws.profile.lang || 'hi'].label})</span>
                </div>
                <div className="muted" style={{ fontSize: 15 }}>
                  {(ws.profile.conditions || []).map((c) => {
                    const d = getDiseaseById(c);
                    return d ? `${d.icon} ${ws.profile.lang === 'kn' ? d.kn : d.hi}` : '';
                  }).filter(Boolean).join(' · ')}
                  {ws.meds?.length ? ` · 💊 ${ws.meds.map((m) => localMedName(m, ws.profile.lang || 'hi')).join(', ')}` : ''}
                </div>
              </div>
              <span style={{ fontSize: 24, fontWeight: 800, color: '#0d6e63' }}>➔</span>
            </div>
          ))}
        </div>
      )}

      <SupportCard ctx={ctx} langOverride={uiLang} />
    </div>
  );
}

const SUPPORT_EMAIL = 'trlalic1030u@gmail.com';

function SupportCard({ ctx, langOverride }) {
  const activeLang = langOverride || ctx.lang || 'hi';
  const copyEmail = async () => {
    try {
      await navigator.clipboard.writeText(SUPPORT_EMAIL);
      ctx.setToast(activeLang === 'kn' ? '✅ ಇಮೇಲ್ ವಿಳಾಸ ಕಾಪಿ ಆಗಿದೆ' : '✅ सपोर्ट ईमेल कॉपी हो गया');
    } catch {
      ctx.setToast(`📧 ${SUPPORT_EMAIL}`);
    }
  };
  const speakSupport = () => {
    const msg = activeLang === 'kn'
      ? `ಆ್ಯಪ್ ಬಳಸುವಲ್ಲಿ ಯಾವುದೇ ಸಮಸ್ಯೆ ಅಥವಾ ಪ್ರಶ್ನೆ ಇದ್ದರೆ, ನಮಗೆ ಇಮೇಲ್ ಕಳುಹಿಸಿ: ${SUPPORT_EMAIL}`
      : `ऐप चलाने में कोई भी समस्या या सवाल हो, तो हमें ईमेल भेजें: ${SUPPORT_EMAIL}`;
    ctx.say([msg], activeLang, { force: true });
  };

  return (
    <div className="card col" style={{ borderLeft: '4px solid #0d6e63', gap: 10 }}>
      <div className="row" style={{ justifyContent: 'space-between', alignItems: 'center' }}>
        <h2 style={{ margin: 0, fontSize: 19 }}>
          🛟 {activeLang === 'kn' ? 'ಸಹಾಯ ಮತ್ತು ಬೆಂಬಲ (Support)' : 'सहायता और संपर्क (Support)'}
        </h2>
        <button type="button" className="mini-btn" onClick={speakSupport}>
          🔊 {activeLang === 'kn' ? 'ಕೇಳಿ' : 'सुनें'}
        </button>
      </div>
      <div className="muted" style={{ fontSize: 15, lineHeight: 1.45 }}>
        {activeLang === 'kn'
          ? 'ಆ್ಯಪ್ ಬಳಸುವಲ್ಲಿ ಯಾವುದೇ ತೊಂದರೆ ಅಥವಾ ಪ್ರಶ್ನೆ ಇದ್ದರೆ ಇಮೇಲ್ ಮಾಡಿ:'
          : 'ऐप में कोई भी समस्या या सवाल हो तो इस ईमेल पर संपर्क करें:'}
      </div>
      <div style={{ fontWeight: 800, fontSize: 17, color: '#084c44', wordBreak: 'break-all' }}>
        📧 {SUPPORT_EMAIL}
      </div>
      <div className="row" style={{ gap: 8 }}>
        <a
          href={`mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent('Dawai Saathi App Support')}`}
          className="mini-btn primary"
          style={{ flex: 1, textAlign: 'center', textDecoration: 'none', display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}
        >
          ✉️ {activeLang === 'kn' ? 'ಇಮೇಲ್ ಕಳುಹಿಸಿ' : 'ईमेल भेजें'}
        </a>
        <button type="button" className="mini-btn" onClick={copyEmail}>
          📋 {activeLang === 'kn' ? 'ಕಾಪಿ' : 'कॉपी करें'}
        </button>
      </div>
    </div>
  );
}

function MedCard({ m, lang, pick, onClick }) {
  const T = S[lang];
  const d = m.drugId && drugById(m.drugId);
  const nativeTitle = localMedName(m, lang);
  return (
    <div className={'card medcard' + (pick ? ' pick' : '')} onClick={onClick}>
      <div className="icon">{m.status === 'unclear' ? '⚠️' : d ? (PICON[d.purpose] || '💊') : '❓'}</div>
      <div style={{ flex: 1 }}>
        <div className="nm">
          {nativeTitle} {m.strength && <span className="muted">({toLocalDigits(m.strength, lang)})</span>}
        </div>
        <div className="sub-en">{m.printedName && m.printedName !== m.name ? m.printedName : m.name}</div>
        <div className="tag-row">
          {d && <span className="pill-tag">{T.purpose[d.purpose]}</span>}
          {m.food && <span className="pill-tag food">{FOODICON[m.food]} {T.food[m.food]}</span>}
          {m.status === 'unclear' ? (
            <span className="pill-tag warn">⚠️ {T.unclearFreq}</span>
          ) : (
            <span className="pill-tag">⏰ {schedText({ ...m, food: null }, lang)} · {durText(m, lang) || T.ongoing}</span>
          )}
        </div>
      </div>
    </div>
  );
}

function Logs({ ctx }) {
  const logs = ctx.st.logs.filter((l) => l.type !== 'call').slice(0, 8);
  if (!logs.length) return null;
  return (
    <div className="card">
      <h2>📋 {ctx.T.ui.log}</h2>
      {logs.map((l, i) => (
        <div key={i} className="muted" style={{ padding: '4px 0' }}>
          {LOGICON[l.type]} {new Date(l.at).toLocaleString('en-IN', { hour: '2-digit', minute: '2-digit', day: 'numeric', month: 'short' })} · {l.type}
          {l.items ? ' · ' + l.items.map((x) => localMedName(x, ctx.lang)).join(', ') : ''}
          {l.body ? ' · ' + l.body : ''}
        </div>
      ))}
    </div>
  );
}

// Patient- & Disease-Configured Dashboard!
function Home({ ctx, doses }) {
  const { T, say, go, st, lang, simulateCallNow, markDoseTakenDirect } = ctx;
  const takenCount = doses.filter((d) => d.status === 'taken').length;
  const pct = doses.length ? Math.round((takenCount / doses.length) * 100) : 0;
  const realDate = new Date();
  const patientConditions = (st.profile.conditions || []).map((id) => getDiseaseById(id)).filter(Boolean);

  const speakCareTips = () => {
    const lines = patientConditions.map((c) => (lang === 'kn' ? c.careKn : c.careHi));
    if (lines.length) say(lines, lang, { force: true });
  };

  return (
    <div className="col">
      {/* Live Real-Time Clock Card */}
      <div className="card row" style={{ justifyContent: 'space-between', padding: '12px 16px' }}>
        <div>
          <div className="muted" style={{ fontSize: 14, fontWeight: 700 }}>
            📅 {realDate.toLocaleDateString(lang === 'kn' ? 'kn-IN' : 'hi-IN', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}
          </div>
          <div style={{ fontSize: 28, fontWeight: 800, color: 'var(--patient-accent, #084c44)' }}>
            🕐 {realDate.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
          </div>
        </div>
        <button className="mini-btn primary" onClick={simulateCallNow}>
          📞 {lang === 'kn' ? 'ಕರೆ ಪರೀಕ್ಷಿಸಿ' : 'कॉल टेस्ट'}
        </button>
      </div>

      {/* Personalized Disease / Condition Care Banner configured from Startup speech */}
      {patientConditions.length > 0 && (
        <div
          className="condition-banner"
          style={{
            background: patientConditions[0].bg,
            borderColor: patientConditions[0].theme + '44',
          }}
        >
          <div className="row" style={{ justifyContent: 'space-between' }}>
            <div style={{ fontWeight: 800, fontSize: 19, color: patientConditions[0].theme }}>
              {patientConditions.map((c) => `${c.icon} ${lang === 'kn' ? c.kn : c.hi}`).join(' · ')}
            </div>
            <button className="mini-btn" onClick={speakCareTips}>
              🔊 {lang === 'kn' ? 'ಸಲಹೆ ಕೇಳಿ' : 'सलाह सुनें'}
            </button>
          </div>
          {patientConditions.map((c) => (
            <div key={c.id} style={{ fontSize: 17, fontWeight: 600 }}>
              • {lang === 'kn' ? c.careKn : c.careHi}
            </div>
          ))}
        </div>
      )}

      <div className="action-grid">
        <button className="huge scan" style={{ flexDirection: 'column', gap: 6, padding: 16 }} onClick={() => go('scan')}>
          <span className="emoji">📷</span>
          <span style={{ fontSize: 20 }}>{T.scanBtn}</span>
        </button>
        <button className="huge ask" style={{ flexDirection: 'column', gap: 6, padding: 16 }} onClick={() => go('ask')}>
          <span className="emoji">🎤</span>
          <span style={{ fontSize: 20 }}>{T.askBtn}</span>
        </button>
      </div>

      <button className="sched-hero-btn" onClick={() => go('scheduler')}>
        <span>📅 {lang === 'kn' ? `${toNativeScript(st.profile.name, 'kn')} ಅವರ ಔಷಧಿ ವೇಳಾಪಟ್ಟಿ` : `${toNativeScript(st.profile.name, 'hi')} जी की दवाई समय-सारणी`}</span>
        <span style={{ fontSize: 28 }}>➔</span>
      </button>

      {doses.length > 0 && (
        <div className="card">
          <div className="row" style={{ justifyContent: 'space-between' }}>
            <h2 style={{ margin: 0 }}>⏰ {T.ui.today}</h2>
            <span style={{ fontWeight: 800, color: '#0d6e63' }}>
              {toLocalDigits(takenCount, lang)} / {toLocalDigits(doses.length, lang)} {lang === 'kn' ? 'ಪೂರ್ಣ' : 'पूरी'}
            </span>
          </div>
          <div className="progress-track"><div className="progress-fill" style={{ width: `${pct}%` }} /></div>
          <div style={{ marginTop: 10 }}>
            {doses.map((d) => (
              <div className="dose" key={d.id}>
                <div>
                  <div style={{ fontSize: 21, fontWeight: 800 }}>{toLocalDigits(fmtTime(d.minutes), lang)} · {T.slot[d.slot]}</div>
                  <div style={{ fontSize: 19, fontWeight: 800, color: '#084c44' }}>
                    {d.items.map((i) => {
                      const med = st.meds.find((x) => x.id === i.medId) || i;
                      return localMedName(med, lang);
                    }).join(' ، ')}
                  </div>
                </div>
                <div className="row" style={{ gap: 6 }}>
                  {d.status === 'pending' && (
                    <button className="mini-btn primary" onClick={() => markDoseTakenDirect(d)}>
                      ✅ {lang === 'kn' ? 'ತೆಗೆದುಕೊಂಡೆ' : 'ले ली'}
                    </button>
                  )}
                  <span style={{ fontSize: 26 }}>{STATUS[d.status]}</span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {st.meds.length > 0 && (
        <>
          <div className="row" style={{ justifyContent: 'space-between' }}>
            <h2>💊 {T.ui.meds}</h2>
            <button className="mini-btn" onClick={() => go('explore')}>➕ {lang === 'kn' ? 'ಹೊಸ ಔಷಧಿ' : 'दवाई जोड़ें'}</button>
          </div>
          {st.meds.map((m) => (
            <MedCard key={m.id} m={m} lang={lang} onClick={() => say(medReadback(m, lang).slice(0, 1), lang, { force: true })} />
          ))}
        </>
      )}

      {st.meds.length === 0 && (
        <div className="card col" style={{ textAlign: 'center', padding: 24 }}>
          <div style={{ fontSize: 54 }}>📋</div>
          <div style={{ fontSize: 21, fontWeight: 800 }}>
            {lang === 'kn' ? 'ಇನ್ನೂ ಯಾವುದೇ ಔಷಧಿ ಸೇರಿಸಿಲ್ಲ' : 'अभी कोई दवाई नहीं जुड़ी है'}
          </div>
          <button className="primary" onClick={() => go('explore')}>
            🔍 {lang === 'kn' ? 'ಔಷಧಿ ಹುಡುಕಿ ಸೇರಿಸಿ' : 'दवाई खोजें और शेड्यूल बनाएँ'}
          </button>
        </div>
      )}

      <Logs ctx={ctx} />
      <SupportCard ctx={ctx} />
    </div>
  );
}

// Clear, Native-Language Visual & Spoken Medicine Scheduler
function Scheduler({ ctx, doses }) {
  const { st, lang, T, say, go, markDoseTakenDirect } = ctx;
  const plan = st.plan || [];
  const sosMeds = st.meds.filter((m) => m.sos);

  const slotMeta = [
    { key: 'morning', icon: '🌅', hi: 'सुबह की दवाई', kn: 'ಬೆಳಿಗ್ಗೆಯ ಔಷಧಿ' },
    { key: 'afternoon', icon: '☀️', hi: 'दोपहर की दवाई', kn: 'ಮಧ್ಯಾಹ್ನದ ಔಷಧಿ' },
    { key: 'night', icon: '🌙', hi: 'रात की दवाई', kn: 'ರಾತ್ರಿಯ ಔಷಧಿ' },
  ];

  const speakEntry = (entry) => {
    const line = `${timePhrase(entry.minutes, lang)}: ` + entry.items.map((it) => {
      const m = st.meds.find((x) => x.id === it.medId) || it;
      const nm = localMedName(m, lang);
      const q = T.qty(it.qty || 1, it.form);
      const fd = it.food ? T.food[it.food] : '';
      return [nm, q, fd].filter(Boolean).join(', ');
    }).join('। ');
    say([line], lang, { force: true });
  };

  const speakFullSchedule = () => {
    if (!plan.length) {
      say([lang === 'kn' ? 'ಇನ್ನೂ ವೇಳಾಪಟ್ಟಿ ಸಿದ್ಧವಾಗಿಲ್ಲ.' : 'अभी कोई दवाई समय-सारणी में नहीं है।'], lang, { force: true });
      return;
    }
    const lines = [
      lang === 'kn' ? `${st.profile.name} ಅವರೇ, ನಿಮ್ಮ ದೈನಂದಿನ ಔಷಧಿ ವೇಳಾಪಟ್ಟಿ ಹೀಗಿದೆ.` : `${st.profile.name} जी, आपकी रोज़ की दवाई की समय-सारणी यह है।`,
      ...plan.map((p) => {
        const medsPart = p.items.map((it) => {
          const m = st.meds.find((x) => x.id === it.medId) || it;
          return [localMedName(m, lang), T.qty(it.qty || 1, it.form), it.food ? T.food[it.food] : ''].filter(Boolean).join(' ');
        }).join(T.and);
        return `${timePhrase(p.minutes, lang)}: ${medsPart}${T.stop}`;
      }),
    ];
    say(lines, lang, { force: true });
  };

  return (
    <div className="col">
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <h1>📅 {lang === 'kn' ? `${toNativeScript(st.profile.name, 'kn')} ವೇಳಾಪಟ್ಟಿ` : `${toNativeScript(st.profile.name, 'hi')} जी की समय-सारणी`}</h1>
        <button className="mini-btn" onClick={() => go('explore')}>➕ {lang === 'kn' ? 'ಸೇರಿಸಿ' : 'दवाई जोड़ें'}</button>
      </div>

      {plan.length > 0 && (
        <div className="row">
          <button className="primary" style={{ flex: 2 }} onClick={speakFullSchedule}>
            🔊 {lang === 'kn' ? 'ಪೂರ್ಣ ವೇಳಾಪಟ್ಟಿ ಕೇಳಿ' : 'पूरी समय-सारणी सुनें'}
          </button>
          <button style={{ flex: 1 }} onClick={() => { ctx.setPendingMeals({}); go('meals'); }}>
            🍽️ {lang === 'kn' ? 'ಸಮಯ ಬದಲಿಸಿ' : 'समय बदलें'}
          </button>
        </div>
      )}

      {plan.length === 0 && sosMeds.length === 0 && (
        <div className="card col" style={{ textAlign: 'center', padding: 26 }}>
          <div style={{ fontSize: 54 }}>📅</div>
          <div style={{ fontSize: 22, fontWeight: 800 }}>
            {lang === 'kn' ? 'ವೇಳಾಪಟ್ಟಿ ಖಾಲಿಯಾಗಿದೆ' : 'समय-सारणी अभी खाली है'}
          </div>
          <div className="row">
            <button className="primary" style={{ flex: 1 }} onClick={() => go('scan')}>📷 {T.scanBtn}</button>
            <button style={{ flex: 1 }} onClick={() => go('explore')}>💊 {lang === 'kn' ? 'ಔಷಧಿ ಹುಡುಕಿ' : 'दवाई खोजें'}</button>
          </div>
        </div>
      )}

      {slotMeta.map((sl) => {
        const entries = plan.filter((p) => p.slot === sl.key);
        if (!entries.length) return null;
        return (
          <div key={sl.key} className="slot-card">
            <div className={`slot-head ${sl.key}`}>
              <span>{sl.icon} {lang === 'kn' ? sl.kn : sl.hi}</span>
              <span>{toLocalDigits(entries.length, lang)} {lang === 'kn' ? 'ಸಮಯ' : 'समय'}</span>
            </div>
            <div className="slot-body">
              {entries.map((entry) => {
                const todayDose = doses.find((d) => d.minutes === entry.minutes);
                return (
                  <div key={entry.minutes} className="col" style={{ gap: 8 }}>
                    <div className="row" style={{ justifyContent: 'space-between' }}>
                      <div style={{ fontSize: 21, fontWeight: 800 }}>
                        ⏰ {timePhrase(entry.minutes, lang)} ({toLocalDigits(fmtTime(entry.minutes), lang)})
                      </div>
                      <div className="row" style={{ gap: 6 }}>
                        <button className="mini-btn" onClick={() => speakEntry(entry)}>🔊</button>
                        {todayDose?.status === 'pending' && (
                          <button className="mini-btn primary" onClick={() => markDoseTakenDirect(todayDose)}>
                            ✅ {lang === 'kn' ? 'ತೆಗೆದುಕೊಂಡೆ' : 'ले ली'}
                          </button>
                        )}
                        {todayDose && todayDose.status !== 'pending' && (
                          <span style={{ fontSize: 24 }}>{STATUS[todayDose.status]}</span>
                        )}
                      </div>
                    </div>

                    {entry.items.map((it) => {
                      const med = st.meds.find((x) => x.id === it.medId) || it;
                      const drug = med.drugId ? drugById(med.drugId) : null;
                      return (
                        <div key={it.medId} className="sched-med-row">
                          <div style={{ flex: 1 }}>
                            <div className="sched-med-name">
                              {drug ? (PICON[drug.purpose] || '💊') : '💊'} {localMedName(med, lang)}
                              {med.strength ? ` (${toLocalDigits(med.strength, lang)})` : ''}
                            </div>
                            <div className="sched-med-meta">
                              {[
                                T.qty(it.qty || 1, it.form),
                                it.food ? `${FOODICON[it.food]} ${T.food[it.food]}` : '',
                                drug ? T.purpose[drug.purpose] : '',
                                durText(med, lang),
                              ].filter(Boolean).join(' · ')}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                );
              })}
            </div>
          </div>
        );
      })}

      {sosMeds.length > 0 && (
        <div className="slot-card">
          <div className="slot-head sos"><span>🆘 {T.slot.sos}</span></div>
          <div className="slot-body">
            {sosMeds.map((m) => {
              const drug = m.drugId ? drugById(m.drugId) : null;
              return (
                <div key={m.id} className="sched-med-row">
                  <div>
                    <div className="sched-med-name">{localMedName(m, lang)}</div>
                    <div className="sched-med-meta">
                      {[drug ? T.purpose[drug.purpose] : '', m.food ? T.food[m.food] : ''].filter(Boolean).join(' · ')}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

// Dynamic Medicine Explorer — defaults to the patient's spoken condition category!
function Explorer({ ctx }) {
  const { st, lang, T, say, ad, startAddDrug } = ctx;
  const defaultCat = CATEGORIES.some((c) => c.id === st.profile?.conditions?.[0]) ? st.profile.conditions[0] : 'all';
  const [cat, setCat] = useState(defaultCat);
  const [query, setQuery] = useState('');
  const results = useMemo(() => searchMedicines(query, cat, 24), [query, cat]);

  const explainDrug = (d) => {
    const nm = localMedName(d, lang);
    const purp = T.purpose[d.purpose];
    const fd = T.food[d.food];
    const warn = d.warnings[0] ? T.warn[d.warnings[0]] : '';
    const line = lang === 'kn'
      ? `${nm}: ${purp}. ಇದನ್ನು ${fd} ತೆಗೆದುಕೊಳ್ಳಲಾಗುತ್ತದೆ. ${warn}`
      : `${nm}: यह ${purp} है। इसे आम तौर पर ${fd} लिया जाता है। ${warn}`;
    say([line], lang, { force: true });
  };

  const onVoiceSearch = (r) => {
    const spoken = r?.transcripts?.[0]?.text?.trim() || '';
    if (!spoken) return;
    if (detectRedFlag(spoken)) return ctx.redFlag(detectLang(spoken) || lang);
    const match = resolveDrug(spoken);
    if (match.drug) {
      setCat('all');
      setQuery(match.drug.generic);
      explainDrug(match.drug);
    } else {
      setCat('all');
      setQuery(spoken);
    }
  };

  return (
    <div className="col">
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <h1>💊 {lang === 'kn' ? 'ಔಷಧಿ ಹುಡುಕಾಟ' : 'दवाई खोजें'}</h1>
        {query && (
          <button className="mini-btn" onClick={() => setQuery('')}>
            ✖️ {lang === 'kn' ? 'ಎಲ್ಲಾ ತೋರಿಸಿ' : 'सब दिखाएँ'}
          </button>
        )}
      </div>

      <PTT ad={ad} lang={lang} T={T} onResult={onVoiceSearch} />

      <div className="chips">
        {CATEGORIES.map((c) => (
          <button
            key={c.id}
            className="chip"
            style={cat === c.id && !query ? { background: '#0d6e63', color: '#fff', borderColor: '#0d6e63' } : undefined}
            onClick={() => { setQuery(''); setCat(c.id); }}
          >
            {c.icon} {lang === 'kn' ? c.kn : c.hi}
          </button>
        ))}
      </div>

      <div className="col">
        {results.map((d) => (
          <div key={d.id} className="card col" style={{ gap: 8 }}>
            <div className="row" style={{ justifyContent: 'space-between', alignItems: 'flex-start' }}>
              <div>
                <div style={{ fontSize: 22, fontWeight: 800, color: '#084c44' }}>
                  {PICON[d.purpose] || '💊'} {localMedName(d, lang)}
                </div>
                <div className="muted" style={{ fontSize: 14 }}>
                  {d.brands.slice(0, 4).map((b) => toNativeScript(b, lang)).join(' · ')}
                </div>
              </div>
              <button className="mini-btn" onClick={() => explainDrug(d)}>🔊 {lang === 'kn' ? 'ಕೇಳಿ' : 'सुनें'}</button>
            </div>
            <div className="tag-row">
              <span className="pill-tag">{T.purpose[d.purpose]}</span>
              <span className="pill-tag food">{FOODICON[d.food]} {T.food[d.food]}</span>
              {d.warnings[0] && <span className="pill-tag warn">⚠️ {T.warn[d.warnings[0]]}</span>}
            </div>
            <button className="primary mini-btn" onClick={() => startAddDrug(d)}>
              ➕ {lang === 'kn' ? 'ವೇಳಾಪಟ್ಟಿಗೆ ಸೇರಿಸಿ' : 'अपनी समय-सारणी में जोड़ें'}
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}

function Scan({ ctx }) {
  const { T, lang, say, ad, go, setDraft } = ctx;
  const [state, setState] = useState('camera');

  const process = async (input) => {
    setState('reading');
    say([T.reading], lang, { force: true });
    const res = await ad.vision.read(input).catch(() => null);
    const v = validateExtraction(res);
    if (!v.ok) {
      setState('retake');
      say([T.retake], lang, { force: true });
      return;
    }
    setDraft(v.meds);
    go('review');
  };

  return (
    <div className="col">
      <Back ctx={ctx} />
      {state === 'camera' && <Camera T={T} lang={lang} say={say} onCapture={process} />}
      {state === 'reading' && <div className="say">⏳ {T.reading}</div>}
      {state === 'retake' && (
        <>
          <div className="say warn-say">⚠️ {T.retake}</div>
          <button className="primary huge" onClick={() => setState('camera')}>{T.ui.retakeBtn}</button>
        </>
      )}
      {ad.demo && state !== 'reading' && (
        <div className="card">
          <div className="muted" style={{ fontWeight: 700, marginBottom: 8 }}>📄 {T.ui.samples}</div>
          <div className="chips">
            {SAMPLES.map((s) => (
              <button key={s.id} className="chip" onClick={() => process({ sampleId: s.id, image: s.image })}>
                <img src={s.image} width="38" alt="" style={{ verticalAlign: 'middle', borderRadius: 6, marginRight: 6 }} />
                {lang === 'kn' ? s.labelKn : s.label}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function Review({ ctx }) {
  const { T, say, go, draft, lang, gate, setEditIdx } = ctx;
  const [mode, setMode] = useState('confirm');
  useEffect(() => { say(buildExplanation(draft, lang), lang); }, []); // eslint-disable-line
  const unclear = draft.some((m) => m.status === 'unclear');
  const yes = () => { if (unclear) { setMode('pick'); say([T.unclearFreq, T.whichWrong], lang, { force: true }); return; } go('meals'); };
  const no = () => { setMode('pick'); say([T.whichWrong], lang, { force: true }); };
  const pick = (i) => { setEditIdx(i); go('correct'); };
  const onVoice = (r) => {
    const text = gate(r); if (!text) return;
    if (mode === 'pick') { const i = pickOrdinalOrDrug(text, draft); if (i >= 0) pick(i); else say([T.whichWrong], lang, { force: true }); return; }
    const yn = parseYesNo(text); if (yn === 'yes') yes(); else if (yn === 'no') no(); else say([T.confirm], lang, { force: true });
  };
  return (
    <div className="col">
      <Back ctx={ctx} />
      {draft.map((m, i) => (
        <MedCard key={m.id} m={m} lang={lang} pick={mode === 'pick'} onClick={mode === 'pick' ? () => pick(i) : () => say(medReadback(m, lang).slice(0, 1), lang, { force: true })} />
      ))}
      <div className="say">{mode === 'pick' ? T.whichWrong : T.confirm}</div>
      {mode === 'confirm' && (
        <div className="row">
          <button className="yes" onClick={yes}>✅ {T.yes}</button>
          <button className="no" onClick={no}>❌ {T.no}</button>
        </div>
      )}
      <button onClick={() => say(buildExplanation(draft, lang), lang, { force: true })}>🔊 {buildExplanation(draft, lang)[0]}</button>
      <PTT ad={ctx.ad} lang={lang} T={T} onResult={onVoice} demoChips={ctx.ad.demo ? DEMO_YESNO.slice(0, 3) : []} />
    </div>
  );
}

function Correct({ ctx }) {
  const { T, say, draft, setDraft, editIdx, lang, go, gate } = ctx;
  const [m, setM] = useState(draft[editIdx]);
  const [stage, setStage] = useState('edit');
  useEffect(() => { say([T.doctorSaid], lang); }, []); // eslint-disable-line
  const fix = (n) => ({ ...n, status: !(n.slots.morning || n.slots.afternoon || n.slots.night || n.hs || n.sos) ? 'unclear' : n.drugId ? 'ok' : 'unknown' });
  const edit = (patch) => setM((x) => fix({ ...x, ...patch }));
  const readback = (n = m) => { setStage('readback'); say(medReadback(n, lang), lang, { force: true }); };
  const confirm = () => { const d = [...draft]; d[editIdx] = m; setDraft(d); go('review'); };
  const remove = () => { const d = draft.filter((_, i) => i !== editIdx); setDraft(d.length ? d : null); go(d.length ? 'review' : 'home'); };
  const onVoice = (r) => {
    const text = gate(r); if (!text) return;
    if (stage === 'readback') { const yn = parseYesNo(text); if (yn === 'yes') return confirm(); if (yn === 'no') { setStage('edit'); return say([T.doctorSaid], lang, { force: true }); } }
    const p = parseSpokenSchedule(text);
    if (!p) return say([T.doctorSaid], lang, { force: true });
    const n = fix({ ...m, ...p, slots: p.slots || m.slots }); setM(n); readback(n);
  };
  const slotBtn = (k, icon) => <button className={'toggle' + (m.slots[k] ? ' on' : '')} onClick={() => edit({ slots: { ...m.slots, [k]: !m.slots[k] } })}>{icon} {T.slot[k]}</button>;
  return (
    <div className="col">
      <Back ctx={ctx} to="review" />
      <MedCard m={m} lang={lang} />
      <div className="say">{stage === 'readback' ? T.confirm : T.doctorSaid}</div>
      {stage === 'readback' ? (
        <div className="row">
          <button className="yes" onClick={confirm}>✅ {T.yes}</button>
          <button className="no" onClick={() => { setStage('edit'); say([T.doctorSaid], lang, { force: true }); }}>❌ {T.no}</button>
        </div>
      ) : (
        <>
          <div className="row">{slotBtn('morning', '☀️')}{slotBtn('afternoon', '🌤️')}{slotBtn('night', '🌙')}</div>
          <div className="row wrap">
            {['before', 'after', 'empty', 'any'].map((f) => (
              <button key={f} className={'toggle' + (m.food === f ? ' on' : '')} onClick={() => edit({ food: f })}>
                {FOODICON[f]} {T.food[f]}
              </button>
            ))}
          </div>
          <div className="row" style={{ alignItems: 'center' }}>
            <button className="toggle" onClick={() => edit({ durationDays: Math.max(1, (m.durationDays || 1) - 1), ongoing: false })}>➖</button>
            <div style={{ fontSize: 22, fontWeight: 800, flex: 2, textAlign: 'center' }}>
              📅 {m.durationDays ? T.days(m.durationDays) : T.ongoing}
            </div>
            <button className="toggle" onClick={() => edit({ durationDays: (m.durationDays || 0) + 1, ongoing: false })}>➕</button>
          </div>
          <button className="primary huge" style={{ minHeight: 86 }} disabled={m.status === 'unclear'} onClick={() => readback()}>
            🔊 {T.confirm}
          </button>
          <button onClick={remove}>{T.ui.remove}</button>
        </>
      )}
      <PTT ad={ctx.ad} lang={lang} T={T} onResult={onVoice} demoChips={ctx.ad.demo ? [DEMO_YESNO[3], DEMO_YESNO[0], DEMO_YESNO[1]] : []} />
    </div>
  );
}

function Meals({ ctx }) {
  const { T, say, draft, st, lang, go, gate, pendingMeals, setPendingMeals } = ctx;
  const all = mergeMeds(st.meds, draft);
  const [meals, setMeals] = useState(pendingMeals ?? st.meals ?? {});
  const cur = neededMeals(all, meals)[0];
  useEffect(() => { if (cur) say([T.mealQ[cur]], lang); else { setPendingMeals(meals); go('plan'); } }, [cur]); // eslint-disable-line
  if (!cur) return null;
  const set = (min) => setMeals((x) => ({ ...x, [cur]: min }));
  return (
    <div className="col">
      <Back ctx={ctx} to={draft ? 'review' : 'scheduler'} />
      <div className="say">🍽️ {T.mealQ[cur]}</div>
      <div className="row wrap times">
        {MEAL_DEFAULT_OPTIONS[cur].map((m) => (
          <button key={m} onClick={() => set(m)}>{toLocalDigits(fmtTime(m), lang)}</button>
        ))}
      </div>
      <PTT ad={ctx.ad} lang={lang} T={T} demoChips={ctx.ad.demo ? [DEMO_YESNO[4], DEMO_YESNO[5]] : []}
        onResult={(r) => { const text = gate(r); if (!text) return; const min = parseSpokenTime(text, cur); if (min == null) say([T.mealQ[cur]], lang, { force: true }); else set(min); }} />
    </div>
  );
}

function Plan({ ctx }) {
  const { T, say, draft, st, lang, go, up, now, setDraft, pendingMeals, setPendingMeals, gate } = ctx;
  const meals = pendingMeals || st.meals;
  const startDay = dayStart(now());
  const all = mergeMeds(st.meds, draft?.map((m) => ({ ...m, startDay: m.startDay || startDay })));
  const plan = derivePlan(all, meals);

  const localizedPlanLines = useMemo(() => [
    T.planIntro,
    ...plan.map((p) => `${timePhrase(p.minutes, lang)}: ${p.items.map((i) => {
      const med = all.find((x) => x.id === i.medId) || i;
      return localMedName(med, lang);
    }).join(', ')}${T.stop}`),
    T.planOk,
  ], [plan, lang]); // eslint-disable-line

  useEffect(() => { say(localizedPlanLines, lang); }, []); // eslint-disable-line

  const yes = () => {
    up({ meds: all, plan, meals });
    setDraft(null);
    setPendingMeals(null);
    ctx.ad.tts.cancel();
    go('scheduler');
    setTimeout(() => say([T.saved], lang, { force: true }), 80);
  };
  const no = () => { setPendingMeals({}); go('meals'); };

  return (
    <div className="col">
      <Back ctx={ctx} to={draft ? 'review' : 'scheduler'} />
      <div className="card">
        {plan.map((p) => (
          <div className="dose" key={p.minutes}>
            <b style={{ fontSize: 22 }}>⏰ {toLocalDigits(fmtTime(p.minutes), lang)}</b>
            <span style={{ fontWeight: 700, color: '#084c44' }}>
              {p.items.map((i) => {
                const med = all.find((x) => x.id === i.medId) || i;
                return `${localMedName(med, lang)} ${i.food ? FOODICON[i.food] : ''}`;
              }).join(' · ')}
            </span>
          </div>
        ))}
      </div>
      {all.some((m) => m.sos) && (
        <div className="muted">🆘 {T.slot.sos}: {all.filter((m) => m.sos).map((m) => localMedName(m, lang)).join(', ')}</div>
      )}
      <div className="say">{T.planOk}</div>
      <div className="row">
        <button className="yes" onClick={yes}>✅ {T.yes}</button>
        <button className="no" onClick={no}>❌ {T.no}</button>
      </div>
      <PTT ad={ctx.ad} lang={lang} T={T} demoChips={ctx.ad.demo ? DEMO_YESNO.slice(0, 2) : []}
        onResult={(r) => { const t = gate(r); if (!t) return; const yn = parseYesNo(t); if (yn === 'yes') yes(); else if (yn === 'no') no(); else say([T.planOk], lang, { force: true }); }} />
    </div>
  );
}

// Follow-up Ask screen dynamically tailored to the patient's own spoken medicines in native language!
function Ask({ ctx }) {
  const { st, lang, say, redFlag } = ctx;
  const [fails, setFails] = useState(0);
  const [replyLang, setReplyLang] = useState(lang);
  const [heard, setHeard] = useState('');
  const [ans, setAns] = useState(null);
  const [fb, setFb] = useState(null);
  const T = S[replyLang];
  const meds = st.meds.filter((m) => m.drugId);
  const topicKeys = Object.keys(TOPICS);

  // Dynamically generate native-language demo chips from the patient's own medicines!
  const personalizedChips = useMemo(() => {
    if (!meds.length) return DEMO_TRANSCRIPTS;
    const chips = [];
    meds.slice(0, 3).forEach((m) => {
      const nm = localMedName(m, replyLang);
      if (replyLang === 'kn') {
        chips.push({ label: `🗣️ ${nm} ಖಾಲಿ ಹೊಟ್ಟೆಯಲ್ಲಿ?`, stt: { transcripts: [{ text: `${m.name} ಖಾಲಿ ಹೊಟ್ಟೆಯಲ್ಲಿ ತೆಗೆದುಕೊಳ್ಳಬಹುದೇ?`, confidence: 0.92 }] } });
        chips.push({ label: `🗣️ ${nm} ಮರೆತರೆ?`, stt: { transcripts: [{ text: `${m.name} ಮರೆತರೆ ಏನು ಮಾಡಬೇಕು?`, confidence: 0.92 }] } });
      } else {
        chips.push({ label: `🗣️ ${nm} खाली पेट?`, stt: { transcripts: [{ text: `${m.name} खाली पेट ले सकते हैं?`, confidence: 0.92 }] } });
        chips.push({ label: `🗣️ ${nm} भूल गए तो?`, stt: { transcripts: [{ text: `${m.name} भूल गया तो क्या करें?`, confidence: 0.92 }] } });
      }
    });
    chips.push({ label: '🔊 शोर / Noisy', stt: { transcripts: [{ text: '...pet ... le', confidence: 0.31 }] } });
    chips.push({ label: '🚨 सीने में दर्द', stt: { transcripts: [{ text: 'सीने में दर्द हो रहा है, दवाई लूँ?', confidence: 0.9 }] } });
    return chips;
  }, [meds, replyLang]);

  const run = (r) => {
    if (r?.fromLiveMic && !r?.transcripts?.length && !r?.noisy) return;
    const res = handleUtterance(r, { lang: replyLang, meds: st.meds, failures: fails });
    setHeard(r.transcripts?.[0]?.text || '—');
    setFails(res.failures);
    setAns(res);
    if (res.kind === 'red_flag') return redFlag(res.lang);
    setReplyLang(res.lang);

    if (res.showYesNo && meds.length) {
      setFb({ stage: 'med', i: 0 });
      say([res.text, S[res.lang].ui.askMed(localMedName(meds[0], res.lang))], res.lang, { force: true });
    } else {
      if (res.kind === 'answer') setFb(null);
      say([res.text], res.lang, { force: true });
    }
  };

  const fbQuestion = fb && (
    fb.stage === 'med'
      ? T.ui.askMed(localMedName(meds[fb.i % meds.length], replyLang))
      : T.ui.askTopic(T.ui.topics[topicKeys[fb.i % topicKeys.length]])
  );

  const fbAnswer = (yes) => {
    let n;
    if (fb.stage === 'med') {
      n = yes ? { stage: 'topic', i: 0, med: meds[fb.i % meds.length] } : { ...fb, i: fb.i + 1 };
    } else if (yes) {
      const text = `${fb.med.name} ${TOPICS[topicKeys[fb.i % topicKeys.length]]}`;
      setFb(null);
      setFails(0);
      return run({ transcripts: [{ text, confidence: 1 }] });
    } else {
      n = { ...fb, i: fb.i + 1 };
    }
    setFb(n);
    const nextQ = n.stage === 'med'
      ? T.ui.askMed(localMedName(meds[n.i % meds.length], replyLang))
      : T.ui.askTopic(T.ui.topics[topicKeys[n.i % topicKeys.length]]);
    say([yes ? T.yes : T.no, nextQ], replyLang, { force: true });
  };

  return (
    <div className="col">
      <Back ctx={ctx} />
      {heard && <div className="heard-pill">🗣️ “{heard}”</div>}
      {ans && <div className={'say' + (ans.kind === 'noise' ? ' warn-say' : '')}>{ans.text}</div>}
      {ans?.kind === 'clarify' && (
        <div className="row">
          {ans.options.map((id) => {
            const d = drugById(id);
            return (
              <button key={id} className="toggle" onClick={() => run({ transcripts: [{ text: `${heard} ${d.generic}`, confidence: 1 }] })}>
                {localMedName(d, replyLang)}
              </button>
            );
          })}
        </div>
      )}
      {fb ? (
        <>
          <div className="say">❓ {fbQuestion}</div>
          <div className="row">
            <button className="yes" onClick={() => fbAnswer(true)}>✅ {T.yes}</button>
            <button className="no" onClick={() => fbAnswer(false)}>❌ {T.no}</button>
          </div>
          <button onClick={() => { setFb(null); setFails(0); }}>🎤 {T.ui.hold}</button>
        </>
      ) : (
        <PTT ad={ctx.ad} lang={replyLang} T={T} onResult={run} demoChips={ctx.ad.demo ? personalizedChips : []} />
      )}
    </div>
  );
}

function CallScreen({ dose, ctx, onResult }) {
  const { st, lang, say, ad } = ctx;
  const T = S[lang];
  const [answered, setAnswered] = useState(false);
  const [liveNow, setLiveNow] = useState(() => new Date());

  useEffect(() => {
    const id = setInterval(() => setLiveNow(new Date()), 1000);
    return () => clearInterval(id);
  }, []);

  const activeSlot = dose.liveSlot || (liveNow.getHours() < 12 ? 'morning' : liveNow.getHours() < 17 ? 'afternoon' : 'night');
  const liveDateStr = liveNow.toLocaleDateString(lang === 'kn' ? 'kn-IN' : 'hi-IN', {
    weekday: 'long', day: 'numeric', month: 'long', year: 'numeric',
  });
  const liveTimeStr = liveNow.toLocaleTimeString('en-IN', {
    hour: '2-digit', minute: '2-digit', second: '2-digit',
  });

  const localizedDose = useMemo(() => ({
    ...dose,
    slot: activeSlot,
    items: dose.items.map((it) => {
      const m = st.meds.find((x) => x.id === it.medId) || it;
      return { ...it, name: localMedName(m, lang) };
    }),
  }), [dose, activeSlot, st.meds, lang]);
  const script = callScript(localizedDose, st.profile, lang);

  const finish = (r) => {
    ad.tts.cancel();
    onResult(r);
    if (r === 'taken') setTimeout(() => say([T.callTaken], lang, { force: true }), 60);
    if (r === 'snooze') setTimeout(() => say([T.callSnooze], lang, { force: true }), 60);
  };
  useEffect(() => { navigator.vibrate?.([500, 300, 500, 300, 500]); }, []);
  useEffect(() => { const t = setTimeout(() => finish('no_answer'), answered ? 45000 : 30000); return () => clearTimeout(t); }, [answered]); // eslint-disable-line

  const onVoice = (r) => {
    const top = r.transcripts?.[0];
    if (!top || !normalize(top.text) || top.confidence < 0.15) {
      if (r?.fromLiveMic && !r?.noisy) return;
      return say([T.noise], lang, { force: true });
    }
    if (detectRedFlag(top.text)) { finish('snooze'); return ctx.redFlag(detectLang(top.text) || lang); }
    const yn = parseYesNo(top.text);
    if (yn === 'yes') finish('taken'); else if (yn) finish('snooze'); else say([T.noise], lang, { force: true });
  };

  return (
    <div className="overlay callbg">
      <div className="avatar">📞</div>
      <h1>{T.ui.incoming}</h1>
      <div style={{ color: '#fde68a', fontSize: 17, fontWeight: 700 }}>
        📅 {liveDateStr}
      </div>
      <div style={{ color: '#a7f3d0', fontSize: 22, fontWeight: 800 }}>
        🕐 {liveTimeStr} · {T.slot[activeSlot]} · ({dose.attempts}/3)
      </div>
      {!answered ? (
        <div className="row">
          <button className="key yes" onClick={() => { setAnswered(true); say([script], lang, { force: true }); }}>{T.ui.answer}</button>
          <button className="key no" onClick={() => finish('no_answer')}>{T.ui.decline}</button>
        </div>
      ) : (
        <>
          <div className="say" style={{ color: '#0f172a', textAlign: 'left', fontSize: 19 }}>{script}</div>
          <div className="row">
            <button className="key yes" onClick={() => finish('taken')}>{T.ui.press1}</button>
            <button className="key" style={{ background: '#f59e0b', color: '#fff', border: 0 }} onClick={() => finish('snooze')}>{T.ui.press2}</button>
          </div>
          <PTT ad={ad} lang={lang} T={T} onResult={onVoice} demoChips={ad.demo ? [DEMO_YESNO[0], { label: '🗣️ बाद में', stt: { transcripts: [{ text: 'बाद में', confidence: 0.9 }] } }] : []} />
        </>
      )}
    </div>
  );
}

// Zero-typing Settings screen
function Settings({ ctx, onOpenInstall }) {
  const { st, up, T, say, lang, ad, setToast } = ctx;
  const [s, setS] = useState(st.settings || {});
  const [heardTest, setHeardTest] = useState('');
  const [confirmReset, setConfirmReset] = useState(false);
  const [mics, setMics] = useState([]);

  useEffect(() => {
    if (!navigator.mediaDevices?.enumerateDevices) return;
    navigator.mediaDevices.enumerateDevices()
      .then((list) => setMics(list.filter((d) => d.kind === 'audioinput')))
      .catch(() => {});
  }, []);

  const setMicSetting = (patch) => {
    const next = { ...s, ...patch };
    setS(next);
    up({ settings: next });
  };

  const pasteKey = async (field, label) => {
    try {
      const txt = (await navigator.clipboard.readText()).trim();
      if (!txt) { setToast('📋 Clipboard empty'); return; }
      const next = { ...s, [field]: txt };
      setS(next);
      up({ settings: next });
      setToast(`✅ ${label} saved`);
    } catch {
      setToast('⚠️ Clipboard permission denied');
    }
  };

  return (
    <div className="col">
      <Back ctx={ctx} />
      <h1>{T.ui.settings}</h1>

      <div className="row">
        {['hi', 'kn'].map((l) => (
          <button key={l} className={'toggle' + (st.profile.lang === l ? ' on' : '')} onClick={() => { up({ profile: { ...st.profile, lang: l, name: toNativeScript(st.profile.name, l) } }); ad.tts.speakSequence([S[l].voiceTest], l, { force: true }); }}>
            🔊 {S[l].label}
          </button>
        ))}
      </div>

      <SupportCard ctx={ctx} />

      <div className="card col">
        <h2>🎙️ {lang === 'kn' ? 'ಮೈಕ್ರೊಫೋನ್ ವಿಧಾನ' : 'माइक्रोफ़ोन मोड'}</h2>
        <div className="row wrap">
          {[
            ['auto', `🔄 Auto (${ad.micProfile === 'phone' ? '📱' : '💻'})`],
            ['laptop', '💻 Laptop'],
            ['phone', '📱 Phone'],
          ].map(([id, lbl]) => (
            <button
              key={id}
              className={'mini-btn' + ((s.micProfile || 'auto') === id ? ' primary' : '')}
              style={{ flex: 1 }}
              onClick={() => setMicSetting({ micProfile: id })}
            >
              {lbl}
            </button>
          ))}
        </div>
        {mics.length > 1 && (
          <div className="chips">
            {mics.map((m, idx) => (
              <button
                key={m.deviceId || idx}
                className="chip"
                style={(s.micDeviceId || '') === m.deviceId ? { background: '#0d6e63', color: '#fff', borderColor: '#0d6e63' } : undefined}
                onClick={() => setMicSetting({ micDeviceId: m.deviceId })}
              >
                🎤 {m.label || `Mic ${idx + 1}`}
              </button>
            ))}
          </div>
        )}
        <div className="muted">🔊 TTS: <b>{ad.tts.name}</b> · 🎤 STT: <b>{ad.stt.name}</b> · 📷 OCR: <b>{ad.vision.name}</b></div>
        <button className="primary" onClick={() => say([T.voiceTest], lang, { force: true })}>🔊 {T.voiceTest}</button>
        <PTT ad={ad} lang={lang} T={T} onResult={(r) => { const txt = r.transcripts?.[0]?.text || '—'; setHeardTest(txt); if (txt !== '—') say([txt], lang, { force: true }); }} />
        {heardTest && <div className="say">🗣️ “{heardTest}”</div>}
      </div>

      <button className="primary" onClick={onOpenInstall}>
        📲 {lang === 'kn' ? 'ಫೋನ್‌ನಲ್ಲಿ ಆ್ಯಪ್ ಇನ್‌ಸ್ಟಾಲ್ ಮಾಡಿ (QR / APK)' : 'फ़ोन में मोबाइल ऐप इंस्टॉल करें (QR / APK)'}
      </button>

      <button onClick={() => ctx.go('startup')}>👥 {lang === 'kn' ? 'ರೋಗಿ ಬದಲಿಸಿ / ಹೊಸ ರೋಗಿ' : 'मरीज़ बदलें / नया मरीज़ जोड़ें'}</button>

      <button
        className={'toggle' + (s.forceDemo ? ' on' : '')}
        onClick={() => { const next = { ...s, forceDemo: !s.forceDemo }; setS(next); up({ settings: next }); }}
      >
        {s.forceDemo ? '🟢 Demo Chips ON' : '⚪ Toggle Demo Chips'}
      </button>

      <details className="card">
        <summary style={{ cursor: 'pointer', fontWeight: 700 }}>🔑 Optional Cloud Keys (Clipboard Paste — Zero Typing)</summary>
        <div className="col" style={{ marginTop: 12 }}>
          <button onClick={() => pasteKey('openaiKey', 'OpenAI / Vision Key')}>📋 Paste Vision/OpenAI Key {s.openaiKey ? '✅' : ''}</button>
          <button onClick={() => pasteKey('sarvamKey', 'Sarvam AI Key')}>📋 Paste Sarvam AI Key {s.sarvamKey ? '✅' : ''}</button>
          <button onClick={() => pasteKey('serverUrl', 'Telephony URL')}>📋 Paste Telephony Server URL {s.serverUrl ? '✅' : ''}</button>
          {(s.openaiKey || s.sarvamKey || s.serverUrl) && (
            <button onClick={() => { setS({}); up({ settings: {} }); setToast('🗑️ Keys cleared'); }}>🗑️ Clear Keys</button>
          )}
        </div>
      </details>

      {!confirmReset ? (
        <button className="no" onClick={() => { setConfirmReset(true); say([T.confirm], lang, { force: true }); }}>🗑️ Reset All Data</button>
      ) : (
        <div className="row">
          <button className="yes" onClick={() => { localStorage.removeItem(KEY); location.reload(); }}>✅ {T.yes}</button>
          <button className="no" onClick={() => setConfirmReset(false)}>❌ {T.no}</button>
        </div>
      )}
    </div>
  );
}
