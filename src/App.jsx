import React, { useEffect, useRef, useState } from 'react'
import { supabase } from './supabaseClient.js'
import { EXAM_META, DEFAULT_SYLLABUS_VIDEO_URL, DEFAULT_PDF_LINKS, INITIAL_SUBJECTS as SUBJECTS } from './vdoData.js'

const KEY = 'vdo_prep_pwa_state_v1'
const EMPTY = { name: '', video: DEFAULT_SYLLABUS_VIDEO_URL, pdf: {}, tests: {}, removed: [], results: {}, plan: {} }
const STATUS = { 'टारगेट पूरा': '#1d7a4f', 'टारगेट नॉट कंप्लीट': '#c77700', 'सक्सेस': '#2457c5', 'फेल्ड': '#c0362c' }
const DEFAULT_TESTS = [1, 2, 3].map(n => ({ id: `test-${n}`, total: 20, durationMinutes: 15 }))

function load() {
  try { return { ...EMPTY, ...JSON.parse(localStorage.getItem(KEY)) } } catch { return EMPTY }
}
export function parseDriveFileId(url = '') {
  const m = url.match(/\/file\/d\/([\w-]+)/) || url.match(/[?&]id=([\w-]+)/)
  return m && /(drive|docs)\.google\.com/.test(url) ? m[1] : null
}
const safeUrl = u => /^(https?:\/\/|\/(?!\/))/i.test(u || '')
function embedUrl(url) {
  const yt = url.match(/(?:youtu\.be\/|youtube\.com\/(?:watch\?(?:.*&)?v=|embed\/|shorts\/|live\/))([\w-]{11})/)
  if (yt) return `https://www.youtube.com/embed/${yt[1]}`
  const id = parseDriveFileId(url)
  return id ? `https://drive.google.com/file/d/${id}/preview` : null
}
const topicsOf = (s, st) => s.topics.filter(t => !st.removed.includes(t.id))
// प्रश्नों वाले टेस्ट
const MCQ = { 'geography-5': [{ id: 'mcq-soil', mcq: true, total: 108, durationMinutes: 90 }] }
const testsOf = (id, st) => [...(st.tests[id] || []).filter(t => !t.id.startsWith('test-')), ...(MCQ[id] || [])]
const RUN_KEY = 'vdo_mcq_soil'
const readRun = () => { try { return JSON.parse(localStorage.getItem(RUN_KEY)) } catch { return null } }

// प्रश्न-वेटेड प्रोग्रेस: केवल टेस्ट से, PDF का वेटेज 0
function progress(topics, st) {
  let all = 0, done = 0, count = 0, tried = 0
  topics.forEach(t => testsOf(t.id, st).forEach(x => {
    all += x.total; count++
    if (st.results[`${t.id}/${x.id}`]) { done += x.total; tried++ }
  }))
  return { pct: all ? Math.round(done * 1000 / all) / 10 : 0, tried, count }
}
const Bar = ({ p }) => (
  <div>
    <div className="bar"><i style={{ width: p.pct + '%' }} /></div>
    <small>{p.pct}% पूरा, {p.tried}/{p.count} टेस्ट दिए</small>
  </div>
)

function TestCard({ test, n, result, edit, onConfig, onRemove, onSubmit }) {
  const [c, setC] = useState(result?.correct ?? '')
  const [w, setW] = useState(result?.wrong ?? '')
  const [left, setLeft] = useState(test.durationMinutes * 60)
  const [end, setEnd] = useState(null)
  const [msg, setMsg] = useState('')
  useEffect(() => { setLeft(test.durationMinutes * 60); setEnd(null) }, [test.durationMinutes])
  useEffect(() => {
    if (!end) return
    const id = setInterval(() => {
      const s = Math.max(0, Math.round((end - Date.now()) / 1000))
      setLeft(s)
      if (!s) { setEnd(null); setMsg('समय समाप्त! अपने सही और गलत उत्तर भरें।') }
    }, 250)
    return () => clearInterval(id)
  }, [end])

  const submit = () => {
    const a = Number(c), b = Number(w)
    if (c === '' || w === '' || !Number.isInteger(a) || !Number.isInteger(b) || a < 0 || b < 0 || a + b > test.total)
      return setMsg(`सही और गलत भरें; दोनों का जोड़ ${test.total} से ज़्यादा न हो।`)
    setMsg('')
    onSubmit(a, b, Math.round((a - b / 3) * 100) / 100)
  }
  const num = (label, value, set) => (
    <label>{label}<input type="number" min="0" inputMode="numeric" value={value} onChange={e => set(e.target.value)} /></label>
  )
  return (
    <div className="card">
      <div className="row between">
        <h3>टेस्ट {n}</h3>
        <b className="clock">{String(Math.floor(left / 60)).padStart(2, '0')}:{String(left % 60).padStart(2, '0')}</b>
      </div>
      <div className="row">
        <button disabled={!!end || !left} onClick={() => setEnd(Date.now() + left * 1000)}>Start</button>
        <button className="alt" disabled={!end} onClick={() => setEnd(null)}>Pause</button>
        <button className="alt" onClick={() => { setEnd(null); setLeft(test.durationMinutes * 60); setMsg('') }}>Reset</button>
      </div>
      <div className="grid2">
        {num('कुल प्रश्न', test.total, v => onConfig({ total: Math.max(1, Math.floor(Number(v)) || 1) }))}
        {num('समय (मिनट)', test.durationMinutes, v => onConfig({ durationMinutes: Math.max(1, Math.floor(Number(v)) || 1) }))}
        {num('सही', c, setC)}
        {num('गलत', w, setW)}
      </div>
      <button className="wide" onClick={submit}>Submit &amp; Sync</button>
      {result && <p className="score">स्कोर: <b>{result.score}</b> / {result.total}</p>}
      {msg && <p role="alert">{msg}</p>}
      {edit && onRemove && <button className="danger" onClick={onRemove}>कस्टम टेस्ट हटाएँ</button>}
    </div>
  )
}

function McqTest({ test, result, onSubmit }) {
  const [data, setData] = useState(null)
  const [run, setRun] = useState(readRun)
  const [done, setDone] = useState(null)
  const [i, setI] = useState(0)
  const [now, setNow] = useState(Date.now())
  const [err, setErr] = useState('')
  useEffect(() => {
    import('./soilTest.js').then(m => setData(m.default)).catch(() => setErr('प्रश्न लोड नहीं हुए। इंटरनेट जोड़कर पेज reload करें।'))
  }, [])
  const store = r => {
    setRun(r)
    try { r ? localStorage.setItem(RUN_KEY, JSON.stringify(r)) : localStorage.removeItem(RUN_KEY) } catch {}
  }
  const finish = () => {
    let c = 0, w = 0
    Object.entries(run.ans).forEach(([n, a]) => { data.key[n] === a ? c++ : w++ })
    setDone(run.ans); store(null)
    onSubmit(c, w, Math.round((c - w / 3) * 100) / 100)
  }
  useEffect(() => {
    if (!run) return
    const id = setInterval(() => setNow(Date.now()), 500)
    return () => clearInterval(id)
  }, [!!run])
  useEffect(() => { if (run && data && now >= run.end) finish() }, [now, data])

  const left = run ? Math.max(0, Math.round((run.end - now) / 1000)) : test.durationMinutes * 60
  const count = run ? Object.keys(run.ans).length : 0
  return (
    <div className="card">
      <div className="row between">
        <h3>मृदा एवं मृदा संरक्षण — {test.total} प्रश्न</h3>
        <b className="clock">{Math.floor(left / 60)}:{String(left % 60).padStart(2, '0')}</b>
      </div>
      {err && <p role="alert">{err}</p>}
      {result && !run && <p className="score">स्कोर: <b>{result.score}</b> / {result.total} (सही {result.correct}, गलत {result.wrong})</p>}
      {!run && <button className="wide" disabled={!data} onClick={() => { setDone(null); setI(0); setNow(Date.now()); store({ end: Date.now() + test.durationMinutes * 60000, ans: {} }) }}>
        {!data ? 'लोड हो रहा है…' : result ? 'दोबारा टेस्ट दें' : 'टेस्ट शुरू करें'}</button>}
      {run && data && <>
        <img className="q" src={data.images[i]} alt={`प्रश्न ${i + 1}`} />
        <div className="opts">
          {['A', 'B', 'C', 'D'].map(o => <button key={o} className={run.ans[i] === o ? 'on' : 'alt'} aria-pressed={run.ans[i] === o}
            onClick={() => {
              const ans = { ...run.ans }
              ans[i] === o ? delete ans[i] : ans[i] = o
              store({ ...run, ans })
            }}>{o}</button>)}
        </div>
        <div className="row between">
          <button className="alt" disabled={!i} onClick={() => setI(i - 1)}>पिछला</button>
          <small>{i + 1}/{test.total}, हल किए {count}</small>
          <button className="alt" disabled={i === test.total - 1} onClick={() => setI(i + 1)}>अगला</button>
        </div>
        <div className="palette">
          {data.images.map((_, n) => <button key={n} className={(run.ans[n] ? 'on' : 'alt') + (n === i ? ' cur' : '')} onClick={() => setI(n)}>{n + 1}</button>)}
        </div>
        <button className="wide" onClick={() => {
          const el = document.getElementById('confirm')
          el.hidden = false
        }}>टेस्ट जमा करें</button>
        <div id="confirm" hidden>
          <p>{test.total - count} प्रश्न बाकी हैं। पक्का जमा करें?</p>
          <button className="danger wide" onClick={finish}>हाँ, जमा करें</button>
        </div>
      </>}
      {done && data && <details>
        <summary>उत्तर देखें</summary>
        {data.images.map((src, n) => <div key={n}>
          <img className="q" loading="lazy" src={src} alt={`प्रश्न ${n + 1}`} />
          <p style={{ color: done[n] === data.key[n] ? '#1d7a4f' : '#c0362c' }}>आपका: {done[n] || 'छोड़ा'}, सही: {data.key[n]}</p>
        </div>)}
      </details>}
    </div>
  )
}

function Pdf({ url, edit, onChange }) {
  const [open, setOpen] = useState(false)
  const id = parseDriveFileId(url)
  return (
    <div className="card">
      <h3>अध्ययन PDF</h3>
      {edit && <label>Drive शेयर लिंक<input value={url} onChange={e => onChange(e.target.value.trim())} /></label>}
      {!url && <p>अभी PDF नहीं जुड़ी है। Edit Mode में लिंक जोड़ें।</p>}
      {id ? <>
        <div className="row">
          <button onClick={() => setOpen(!open)}>{open ? 'प्रीव्यू बंद करें' : 'ऐप में देखें'}</button>
          <a className="btn alt" href={`https://drive.google.com/file/d/${id}/view`} target="_blank" rel="noreferrer">नए टैब में खोलें</a>
          <a className="btn alt" href={`https://drive.google.com/uc?export=download&id=${id}`} target="_blank" rel="noreferrer">Download</a>
        </div>
        {open && <iframe title="PDF" src={`https://drive.google.com/file/d/${id}/preview`} height="480" />}
      </> : safeUrl(url) && <a className="btn" href={url} target="_blank" rel="noreferrer">नए टैब में खोलें</a>}
    </div>
  )
}

const dayKey = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

function Planner({ plan, onSave }) {
  const [sel, setSel] = useState(dayKey(new Date()))
  const [month, setMonth] = useState(new Date(new Date().getFullYear(), new Date().getMonth(), 1))
  const y = month.getFullYear(), m = month.getMonth()
  const entry = plan[sel] || { status: '', target_note: '', achieved_note: '', mistake_note: '' }
  const field = (k, label) => (
    <label>{label}<textarea rows="2" value={entry[k]} onChange={e => onSave(sel, { ...entry, [k]: e.target.value })} /></label>
  )
  return (
    <section className="card">
      <h2>दैनिक प्लानर</h2>
      <div className="row between">
        <button className="alt" aria-label="पिछला महीना" onClick={() => setMonth(new Date(y, m - 1, 1))}>‹</button>
        <b>{month.toLocaleDateString('hi-IN', { month: 'long', year: 'numeric' })}</b>
        <button className="alt" aria-label="अगला महीना" onClick={() => setMonth(new Date(y, m + 1, 1))}>›</button>
      </div>
      <div className="cal">
        {['रवि', 'सोम', 'मंगल', 'बुध', 'गुरु', 'शुक्र', 'शनि'].map(d => <small key={d}>{d}</small>)}
        {Array.from({ length: month.getDay() }, (_, i) => <span key={'e' + i} />)}
        {Array.from({ length: new Date(y, m + 1, 0).getDate() }, (_, i) => {
          const k = dayKey(new Date(y, m, i + 1)), s = plan[k]?.status
          return <button key={k} className={'day' + (k === sel ? ' sel' : '')} title={s || ''} aria-label={`${k} ${s || ''}`}
            style={s ? { background: STATUS[s], color: '#fff' } : null} onClick={() => setSel(k)}>{i + 1}</button>
        })}
      </div>
      <div className="row">{Object.entries(STATUS).map(([s, col]) => <small key={s}><i className="dot" style={{ background: col }} />{s}</small>)}</div>
      <h3>{sel}</h3>
      <label>स्टेटस
        <select value={entry.status} onChange={e => onSave(sel, { ...entry, status: e.target.value })}>
          <option value="">चुनें</option>
          {Object.keys(STATUS).map(s => <option key={s}>{s}</option>)}
        </select>
      </label>
      {field('target_note', 'आज का टारगेट क्या था?')}
      {field('achieved_note', 'अचीव हुआ या नहीं / आज का दिन कैसा गया?')}
      {field('mistake_note', 'क्या गलती रही / क्या किया?')}
    </section>
  )
}

function Mentor() {
  const [user, setUser] = useState(null)
  const [email, setEmail] = useState('')
  const [pass, setPass] = useState('')
  const [msg, setMsg] = useState('')
  useEffect(() => {
    if (!supabase) return
    supabase.auth.getSession().then(({ data }) => setUser(data.session?.user ?? null))
    const { data } = supabase.auth.onAuthStateChange((_e, session) => setUser(session?.user ?? null))
    return () => data.subscription.unsubscribe()
  }, [])
  const login = async () => {
    if (!supabase) return setMsg('Supabase key नहीं जुड़ी है।')
    setMsg('जाँच हो रही है…')
    const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password: pass })
    setMsg(error ? 'Login नहीं हुआ: ' + error.message : '')
    setPass('')
  }
  if (user) return <>
    <button className="alt" onClick={() => supabase.auth.signOut()}>Logout ({user.email})</button>
    <Board />
  </>
  return (
    <section className="card">
      <h2>मेंटर login</h2>
      <label>Email<input type="email" value={email} onChange={e => setEmail(e.target.value)} /></label>
      <label>Password<input type="password" value={pass} onChange={e => setPass(e.target.value)} onKeyDown={e => e.key === 'Enter' && login()} /></label>
      <button className="wide" onClick={login}>Login</button>
      {msg && <p role="status">{msg}</p>}
    </section>
  )
}

function MyRank({ name }) {
  const [rows, setRows] = useState([])
  const [msg, setMsg] = useState('')
  useEffect(() => { setRows([]); setMsg('') }, [name])
  const show = async () => {
    if (!supabase) return setMsg('अभी online जुड़ाव नहीं है।')
    if (!name.trim()) return setMsg('पहले ऊपर अपना नाम लिखें।')
    setMsg('लोड हो रहा है…')
    const { data, error } = await supabase.rpc('vdo_my_rank', { p_name: name })
    if (error) return setMsg('रैंक लोड नहीं हुई: ' + error.message)
    setRows(data); setMsg(data.length ? '' : 'इस नाम से अभी कोई रिज़ल्ट नहीं है।')
  }
  const label = r => r.topic_id === 'all' ? 'कुल रैंक'
    : `${SUBJECTS.flatMap(s => s.topics).find(t => t.id === r.topic_id)?.name || r.topic_id} (${r.test_id})`
  return (
    <section className="card">
      <div className="row between"><h2>मेरे नंबर और रैंक</h2><button onClick={show}>देखें</button></div>
      {msg && <p role="status">{msg}</p>}
      {rows.map(r => (
        <div className="result" key={r.topic_id + r.test_id}>
          <div><b>{label(r)}</b><br /><small>नंबर {r.score}/{r.total}</small></div>
          <b className="clock">{r.rank}/{r.players}</b>
        </div>
      ))}
    </section>
  )
}

function Board() {
  const [rows, setRows] = useState([])
  const [diary, setDiary] = useState([])
  const [q, setQ] = useState('')
  const [msg, setMsg] = useState('')
  const refresh = async () => {
    if (!supabase) return setMsg('Supabase key नहीं जुड़ी है। Vercel में VITE_SUPABASE_ANON_KEY डालें।')
    setMsg('लोड हो रहा है…')
    const { data, error } = await supabase.from('test_results').select('*').order('created_at', { ascending: false }).limit(500)
    if (error) return setMsg('रिज़ल्ट लोड नहीं हुए: ' + error.message)
    setRows(data); setMsg(data.length ? '' : 'अभी कोई रिज़ल्ट नहीं है। अगर होने चाहिए, तो जाँचें कि आपने मेंटर वाले email से login किया है।')
    const plans = await supabase.from('planner_logs').select('*').order('date_key', { ascending: false }).limit(200)
    if (plans.error) return setMsg('Diary लोड नहीं हुई: ' + plans.error.message)
    setDiary(plans.data)
  }
  useEffect(() => { refresh() }, [])
  const topicName = id => SUBJECTS.flatMap(s => s.topics).find(t => t.id === id)?.name || id
  return (
    <section className="card">
      <div className="row between"><h2>विद्यार्थियों के रिज़ल्ट</h2><button onClick={refresh}>Refresh</button></div>
      <label>नाम से खोजें<input value={q} onChange={e => setQ(e.target.value)} /></label>
      {msg && <p role="status">{msg}</p>}
      {rows.filter(r => (r.student_name || '').toLowerCase().includes(q.toLowerCase())).map(r => (
        <div className="result" key={r.id}>
          <div><b>{r.student_name}</b><br />{topicName(r.topic_id)} ({r.test_id})<br />
            <small>{new Date(r.created_at).toLocaleString('hi-IN')}, सही {r.correct_count}, गलत {r.wrong_count}</small></div>
          <b className="clock">{r.score}/{r.total_questions}</b>
        </div>
      ))}
      <h2>प्लानर diary</h2>
      {diary.filter(d => (d.student_name || '').toLowerCase().includes(q.toLowerCase())).map(d => (
        <div className="result" key={d.student_name + d.date_key}>
          <div><b>{d.student_name}, {d.date_key}</b><br />{d.status}<br />
            <small>टारगेट: {d.target_note}<br />दिन: {d.achieved_note}<br />गलती: {d.mistake_note}</small></div>
        </div>
      ))}
    </section>
  )
}

export default function App() {
  const [st, setSt] = useState(load)
  const [view, setView] = useState('home')
  const [sid, setSid] = useState(null)
  const [tid, setTid] = useState(null)
  const [edit, setEdit] = useState(false)
  const [sync, setSync] = useState(supabase ? 'Local ready' : 'Supabase key pending')
  const [install, setInstall] = useState(null)
  const timers = useRef({})

  useEffect(() => {
    try { localStorage.setItem(KEY, JSON.stringify(st)) } catch { setSync('Sync failed') }
  }, [st])
  useEffect(() => {
    const h = e => { e.preventDefault(); setInstall(e) }
    window.addEventListener('beforeinstallprompt', h)
    return () => window.removeEventListener('beforeinstallprompt', h)
  }, [])

  const patch = p => setSt(s => ({ ...s, ...p }))
  const who = st.name.trim() || 'Candidate'
  const subject = SUBJECTS.find(s => s.id === sid)
  const topic = subject?.topics.find(t => t.id === tid)

  const setTests = (id, list) => setSt(s => ({ ...s, tests: { ...s.tests, [id]: list.filter(t => !t.mcq) } }))

  const submit = async (test, correct, wrong, score) => {
    setSt(s => ({ ...s, results: { ...s.results, [`${tid}/${test.id}`]: { correct, wrong, score, total: test.total } } }))
    if (!supabase) return setSync('Supabase key pending')
    const row = { student_name: who, subject_id: sid, topic_id: tid, test_id: test.id, score, total_questions: test.total, correct_count: correct, wrong_count: wrong }
    try {
      let { error } = await supabase.from('test_results').insert({ ...row, duration_minutes: test.durationMinutes })
      if (error?.message.includes('duration_minutes')) ({ error } = await supabase.from('test_results').insert(row))
      setSync(error ? 'Sync failed' : 'Score synced live')
    } catch { setSync('Sync failed') }
  }

  const savePlan = (date, entry) => {
    setSt(s => ({ ...s, plan: { ...s.plan, [date]: entry } }))
    if (!supabase) return setSync('Supabase key pending')
    clearTimeout(timers.current[date])
    timers.current[date] = setTimeout(async () => {
      try {
        const { error } = await supabase.rpc('vdo_save_plan', { p_row: { student_name: who, date_key: date, ...entry } })
        setSync(error ? 'Sync failed' : 'Planner synced')
      } catch { setSync('Sync failed') }
    }, 800)
  }

  const go = v => { setView(v); setSid(null); setTid(null) }
  const overall = progress(SUBJECTS.flatMap(s => topicsOf(s, st)), st)
  const embed = embedUrl(st.video)

  return (
    <div className="app">
      <style>{CSS}</style>
      <header>
        <div className="row between"><h1>VDO तैयारी</h1><small role="status">{supabase && sync === 'Local ready' ? 'Live synced' : sync}</small></div>
        <input aria-label="विद्यार्थी का नाम" placeholder="अपना नाम लिखें" value={st.name} onChange={e => patch({ name: e.target.value })} />
        <nav className="row">
          {[['home', 'विद्यार्थी'], ['plan', 'प्लानर'], ['mentor', 'मेंटर']].map(([v, l]) =>
            <button key={v} className={view === v ? 'on' : 'alt'} onClick={() => go(v)}>{l}</button>)}
          <button className={edit ? 'on' : 'alt'} aria-pressed={edit} onClick={() => setEdit(!edit)}>Edit Mode</button>
          {install && <button onClick={async () => { await install.prompt(); setInstall(null) }}>Install App</button>}
        </nav>
      </header>
      <main>
        {view === 'plan' && <Planner plan={st.plan} onSave={savePlan} />}
        {view === 'mentor' && <Mentor />}
        {view === 'home' && !subject && <>
          <section className="card">
            <h2>सिलेबस वीडियो</h2>
            {edit && <label>YouTube या Drive लिंक<input value={st.video} onChange={e => patch({ video: e.target.value.trim() })} /></label>}
            {embed ? <iframe title="सिलेबस वीडियो" src={embed} height="220" allowFullScreen /> : <p>वीडियो लिंक अभी नहीं जुड़ा है।</p>}
            {safeUrl(st.video) && <a href={st.video} target="_blank" rel="noreferrer">नए टैब में खोलें</a>}
          </section>
          <section className="card hero">
            <h2>आपकी कुल प्रगति</h2>
            <Bar p={overall} />
            <small>परीक्षा: {EXAM_META.questions} प्रश्न, {EXAM_META.marks} अंक, {EXAM_META.minutes} मिनट, नेगेटिव {EXAM_META.negative}</small>
          </section>
          <MyRank name={st.name} />
          <div className="subjects">
            {SUBJECTS.map(s => (
              <button key={s.id} className="card subject" onClick={() => setSid(s.id)}>
                <h3>{s.name}</h3>
                <small>वेटेज {s.weightage}, {topicsOf(s, st).length} टॉपिक</small>
                <Bar p={progress(topicsOf(s, st), st)} />
              </button>
            ))}
          </div>
        </>}
        {view === 'home' && subject && !topic && <>
          <button className="alt" onClick={() => setSid(null)}>सभी विषय</button>
          <section className="card hero">
            <h2>{subject.name}</h2><p>{subject.syllabus}</p>
            <Bar p={progress(topicsOf(subject, st), st)} />
          </section>
          {topicsOf(subject, st).map(t => (
            <div className="row topic" key={t.id}>
              <button className="card" onClick={() => setTid(t.id)}>{t.name}<small>{progress([t], st).tried}/{testsOf(t.id, st).length} टेस्ट</small></button>
              {edit && <button className="danger" onClick={() => patch({ removed: [...st.removed, t.id] })}>हटाएँ</button>}
            </div>
          ))}
          {edit && subject.topics.some(t => st.removed.includes(t.id)) &&
            <button className="alt" onClick={() => patch({ removed: st.removed.filter(id => !subject.topics.some(t => t.id === id)) })}>हटाए गए टॉपिक वापस लाएँ</button>}
        </>}
        {view === 'home' && topic && <>
          <button className="alt" onClick={() => setTid(null)}>{subject.name}</button>
          <h2>{topic.name}</h2>
          <Pdf key={tid} url={st.pdf[tid] ?? DEFAULT_PDF_LINKS[tid] ?? ''} edit={edit} onChange={u => patch({ pdf: { ...st.pdf, [tid]: u } })} />
          {testsOf(tid, st).map((x, i, list) => x.mcq ? (
            <McqTest key={x.id} test={x} result={st.results[`${tid}/${x.id}`]} onSubmit={(a, b, s) => submit(x, a, b, s)} />
          ) : (
            <TestCard key={`${tid}/${x.id}`} test={x} n={i + 1} edit={edit}
              result={st.results[`${tid}/${x.id}`]}
              onConfig={p => setTests(tid, list.map(t => t.id === x.id ? { ...t, ...p } : t))}
              onRemove={x.id.startsWith('custom') ? () => setTests(tid, list.filter(t => t.id !== x.id)) : null}
              onSubmit={(a, b, s) => submit(x, a, b, s)} />
          ))}
          {edit && <button className="wide" onClick={() => setTests(tid, [...testsOf(tid, st), { id: `custom-${Date.now()}`, total: 20, durationMinutes: 15 }])}>नया टेस्ट जोड़ें</button>}
        </>}
      </main>
    </div>
  )
}

const CSS = `
*{box-sizing:border-box}
body{margin:0;background:#f3f5fb;color:#1a1f36;font:16px/1.5 Mukta,'Noto Sans Devanagari',system-ui,sans-serif}
header{background:#1f2a6b;color:#fff;padding:calc(12px + env(safe-area-inset-top)) 14px 12px;border-bottom:5px solid #ffb000}
h1,h2,h3{margin:0;line-height:1.3}h1{font-size:1.5rem}h2{font-size:1.25rem}h3{font-size:1.05rem}
main,header>*{max-width:900px;margin-inline:auto}
main{padding:14px;display:grid;grid-template-columns:minmax(0,1fr);gap:12px}
.row{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin-block:6px}.between{justify-content:space-between}
button,.btn{font:inherit;min-height:42px;padding:6px 14px;border:0;border-radius:8px;background:#ffb000;color:#1a1f36;cursor:pointer;text-decoration:none;display:inline-block}
.alt{background:#e3e7f6}.on{background:#ffb000}.danger{background:#fbe3e1;color:#9c2218}.wide{width:100%}
button:disabled{opacity:.45}:focus-visible{outline:3px solid #2457c5;outline-offset:2px}
input,select,textarea{font:inherit;width:100%;padding:8px;border:1px solid #b9c0dc;border-radius:8px;background:#fff;color:#1a1f36}
label{display:block;margin-block:8px;min-width:0}
.card{background:#fff;border:1px solid #d9def0;border-radius:12px;padding:14px;text-align:left}
.hero{border-left:6px solid #ffb000}
.subjects{display:grid;gap:10px;grid-template-columns:repeat(auto-fill,minmax(250px,1fr))}
.subject small{display:block}
.bar{height:10px;background:#e3e7f6;border-radius:9px;overflow:hidden;margin:8px 0 4px}.bar i{display:block;height:100%;background:#1d7a4f}
.topic{flex-wrap:nowrap;margin:0}.topic .card{flex:1;display:flex;justify-content:space-between;gap:8px}
img.q{display:block;width:100%;background:#fff;margin-block:8px}
.opts{display:grid;grid-template-columns:repeat(4,1fr);gap:8px}
.palette{display:grid;grid-template-columns:repeat(auto-fill,minmax(40px,1fr));gap:4px;max-height:180px;overflow:auto;margin-block:8px}
.palette button{padding:0;min-height:36px}.palette .cur{outline:3px solid #1f2a6b;outline-offset:-3px}
.grid2{display:grid;grid-template-columns:1fr 1fr;gap:0 10px}
.clock{font-size:1.4rem;font-variant-numeric:tabular-nums}.score{font-size:1.15rem}
iframe{width:100%;border:0;margin-top:8px}
.cal{display:grid;grid-template-columns:repeat(7,1fr);gap:4px;text-align:center;margin-block:8px}
.day{padding:0;background:#eef0f9}.day.sel{outline:3px solid #1f2a6b}
.dot{display:inline-block;width:10px;height:10px;border-radius:5px;margin-right:4px}
.result{display:flex;justify-content:space-between;gap:10px;border-top:1px solid #d9def0;padding:10px 0}
`
