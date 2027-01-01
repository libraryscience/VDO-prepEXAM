import React, { useEffect, useMemo, useState } from 'react';
import { EXAM_META, INITIAL_SUBJECTS } from './vdoData';
import { supabase } from './supabaseClient';

const STORAGE_KEY = 'vdo_prep_pwa_state_v1';

function toDrivePreview(url) {
  if (!url) return '';
  const match = url.match(/\/d\/([a-zA-Z0-9_-]+)/);
  if (match && match[1]) {
    return `https://drive.google.com/file/d/${match[1]}/preview`;
  }
  return url;
}

export default function App() {
  const [subjects, setSubjects] = useState(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null');
      return saved?.subjects || INITIAL_SUBJECTS;
    } catch {
      return INITIAL_SUBJECTS;
    }
  });

  const [planner, setPlanner] = useState(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null');
      return saved?.planner || {};
    } catch {
      return {};
    }
  });

  const [studentName, setStudentName] = useState('Candidate 1');
  const [roleView, setRoleView] = useState('student'); // 'student' | 'mentor'
  const [editMode, setEditMode] = useState(false);
  const [selectedSubjectId, setSelectedSubjectId] = useState(null);
  const [selectedTopicId, setSelectedTopicId] = useState(null);
  const [selectedDate, setSelectedDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [installPrompt, setInstallPrompt] = useState(null);
  const [liveResults, setLiveResults] = useState([]);
  const [syncStatus, setSyncStatus] = useState('Local ready');

  useEffect(() => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ subjects, planner }));
  }, [subjects, planner]);

  useEffect(() => {
    const handler = (e) => {
      e.preventDefault();
      setInstallPrompt(e);
    };
    window.addEventListener('beforeinstallprompt', handler);
    return () => window.removeEventListener('beforeinstallprompt', handler);
  }, []);

  async function loadMentorData() {
    if (!supabase) {
      setSyncStatus('Supabase key pending');
      return;
    }
    const { data, error } = await supabase
      .from('test_results')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(50);
    if (!error && data) {
      setLiveResults(data);
      setSyncStatus('Live synced');
    }
  }

  useEffect(() => {
    loadMentorData();
  }, []);

  const stats = useMemo(() => {
    let totalTests = 0;
    let attemptedTests = 0;
    let totalScore = 0;
    let maxScore = 0;

    subjects.forEach((sub) => {
      sub.topicItems.forEach((t) => {
        t.tests.forEach((test) => {
          totalTests += 1;
          maxScore += test.total;
          if (typeof test.score === 'number') {
            attemptedTests += 1;
            totalScore += test.score;
          }
        });
      });
    });

    const pct = maxScore ? Math.max(0, Math.min(100, (totalScore / maxScore) * 100)) : 0;
    return { totalTests, attemptedTests, pct: pct.toFixed(1) };
  }, [subjects]);

  async function handleSaveTest(subId, topicId, testId, correct, wrong, total) {
    const c = Number(correct) || 0;
    const w = Number(wrong) || 0;
    const t = Number(total) || 10;
    const score = Number((c - w * EXAM_META.negativeMarking).toFixed(2));

    setSubjects((prev) =>
      prev.map((sub) => {
        if (sub.id !== subId) return sub;
        return {
          ...sub,
          topicItems: sub.topicItems.map((topic) => {
            if (topic.id !== topicId) return topic;
            return {
              ...topic,
              tests: topic.tests.map((item) =>
                item.id === testId ? { ...item, score, correct: c, wrong: w, total: t } : item
              )
            };
          })
        };
      })
    );

    if (supabase) {
      const { error } = await supabase.from('test_results').insert({
        student_name: studentName,
        subject_id: subId,
        topic_id: topicId,
        test_id: testId,
        score,
        total_questions: t,
        correct_count: c,
        wrong_count: w
      });
      setSyncStatus(error ? 'Sync failed' : 'Score synced live');
      loadMentorData();
    }
  }

  async function savePlannerEntry(patch) {
    const current = planner[selectedDate] || {
      status: 'टारगेट पूरा',
      target_note: '',
      achieved_note: '',
      mistake_note: ''
    };
    const nextEntry = { ...current, ...patch };
    setPlanner((prev) => ({ ...prev, [selectedDate]: nextEntry }));

    if (supabase) {
      await supabase.from('planner_logs').upsert(
        {
          student_name: studentName,
          date_key: selectedDate,
          ...nextEntry,
          updated_at: new Date().toISOString()
        },
        { onConflict: 'student_name,date_key' }
      );
      setSyncStatus('Planner synced');
    }
  }

  const activeSubject = subjects.find((s) => s.id === selectedSubjectId) || null;
  const activeTopic = activeSubject?.topicItems.find((t) => t.id === selectedTopicId) || null;
  const currentDay = planner[selectedDate] || {
    status: 'टारगेट पूरा',
    target_note: '',
    achieved_note: '',
    mistake_note: ''
  };

  return (
    <div style={{ fontFamily: 'system-ui, sans-serif', maxWidth: 960, margin: '0 auto', padding: 16 }}>
      <header style={{ display: 'flex', flexWrap: 'wrap', gap: 8, justifyContent: 'space-between', alignItems: 'center' }}>
        <div>
          <h1 style={{ margin: 0 }}>{EXAM_META.title} — All-in-One PWA</h1>
          <small>
            {EXAM_META.questions} प्रश्न • {EXAM_META.marks} अंक • {EXAM_META.durationMinutes} मि. • 1/3 नेगेटिव • {syncStatus}
          </small>
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          {installPrompt && (
            <button
              onClick={async () => {
                installPrompt.prompt();
                await installPrompt.userChoice;
                setInstallPrompt(null);
              }}
            >
              Install App
            </button>
          )}
          <button onClick={() => setRoleView(roleView === 'student' ? 'mentor' : 'student')}>
            {roleView === 'student' ? 'Mentor View' : 'Candidate View'}
          </button>
          <button onClick={() => setEditMode((v) => !v)}>
            {editMode ? 'Edit: ON' : 'Edit Mode'}
          </button>
        </div>
      </header>

      <section style={{ marginTop: 16, padding: 12, border: '1px solid #334155', borderRadius: 8 }}>
        <strong>Overall Progress (सिर्फ़ Tests के आधार पर, PDF = 0%):</strong> {stats.pct}% ({stats.attemptedTests}/{stats.totalTests} tests)
        <div style={{ marginTop: 8 }}>
          <label>
            Candidate Name:{' '}
            <input value={studentName} onChange={(e) => setStudentName(e.target.value)} />
          </label>
        </div>
      </section>

      {roleView === 'mentor' ? (
        <section style={{ marginTop: 16, padding: 12, border: '1px solid #334155', borderRadius: 8 }}>
          <h2>Mentor Live Score Dashboard</h2>
          <button onClick={loadMentorData}>Refresh Live Scores</button>
          {liveResults.length === 0 ? (
            <p>अभी कोई लाइव स्कोर नहीं आया है (या Supabase key Vercel में जुड़नी बाकी है)[span_2](start_span)[span_2](end_span)[span_3](start_span)[span_3](end_span)।</p>
          ) : (
            <ul>
              {liveResults.map((r) => (
                <li key={r.id}>
                  {r.student_name} — {r.subject_id} / {r.topic_id} ({r.test_id}): <strong>{r.score}</strong> (✔ {r.correct_count}, ✘ {r.wrong_count})
                </li>
              ))}
            </ul>
          )}
        </section>
      ) : activeTopic ? (
        <section style={{ marginTop: 16, padding: 12, border: '1px solid #334155', borderRadius: 8 }}>
          <button onClick={() => setSelectedTopicId(null)}>← Topics पर वापस</button>
          <h2>{activeTopic.title}</h2>

          <h3>PDF Notes (Google Drive)</h3>
          {editMode && (
            <input
              style={{ width: '100%', marginBottom: 8 }}
              placeholder="Google Drive Share Link पेस्ट करें"
              value={activeTopic.driveUrl}
              onChange={(e) => {
                const url = e.target.value;
                setSubjects((prev) =>
                  prev.map((s) =>
                    s.id !== activeSubject.id
                      ? s
                      : {
                          ...s,
                          topicItems: s.topicItems.map((t) =>
                            t.id === activeTopic.id ? { ...t, driveUrl: url } : t
                          )
                        }
                  )
                );
              }}
            />
          )}
          {activeTopic.driveUrl ? (
            <div>
              <a href={activeTopic.driveUrl} target="_blank" rel="noreferrer">
                Drive में खोलें / Download करें
              </a>
              <iframe
                src={toDrivePreview(activeTopic.driveUrl)}
                title={activeTopic.title}
                style={{ width: '100%', height: 360, marginTop: 8, border: '1px solid #475569' }}
              />
            </div>
          ) : (
            <p>इस टॉपिक का Drive लिंक अभी नहीं जुड़ा है।</p>
          )}

          <h3>Tests (Test 1, 2, 3)</h3>
          {activeTopic.tests.map((test) => (
            <TestEditor
              key={test.id}
              test={test}
              onSave={(c, w, total) => handleSaveTest(activeSubject.id, activeTopic.id, test.id, c, w, total)}
            />
          ))}
        </section>
      ) : activeSubject ? (
        <section style={{ marginTop: 16, padding: 12, border: '1px solid #334155', borderRadius: 8 }}>
          <button onClick={() => setSelectedSubjectId(null)}>← Home पर वापस</button>
          <h2>{activeSubject.name} ({activeSubject.weightage} अंक)</h2>
          <p>{activeSubject.syllabus}</p>
          <ul>
            {activeSubject.topicItems.map((t) => (
              <li key={t.id} style={{ marginBottom: 6 }}>
                <button onClick={() => setSelectedTopicId(t.id)}>{t.title}</button>
                {editMode && (
                  <button
                    style={{ marginLeft: 8 }}
                    onClick={() =>
                      setSubjects((prev) =>
                        prev.map((s) =>
                          s.id !== activeSubject.id
                            ? s
                            : { ...s, topicItems: s.topicItems.filter((item) => item.id !== t.id) }
                        )
                      )
                    }
                  >
                    Delete
                  </button>
                )}
              </li>
            ))}
          </ul>
        </section>
      ) : (
        <>
          <section style={{ marginTop: 16, display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 10 }}>
            {subjects.map((sub) => (
              <div key={sub.id} style={{ padding: 12, border: '1px solid #334155', borderRadius: 8 }}>
                <strong>{sub.name}</strong>
                <div>वेटेज: {sub.weightage} • Topics: {sub.topicItems.length}</div>
                <button style={{ marginTop: 8 }} onClick={() => setSelectedSubjectId(sub.id)}>
                  Open Folder
                </button>
              </div>
            ))}
          </section>

          <section style={{ marginTop: 20, padding: 12, border: '1px solid #334155', borderRadius: 8 }}>
            <h2>Daily Planner Calendar</h2>
            <input type="date" value={selectedDate} onChange={(e) => setSelectedDate(e.target.value)} />
            <div style={{ marginTop: 8 }}>
              <select
                value={currentDay.status}
                onChange={(e) => savePlannerEntry({ status: e.target.value })}
              >
                <option>टारगेट पूरा</option>
                <option>टारगेट नॉट कंप्लीट</option>
                <option>सक्सेस</option>
                <option>फेल्ड</option>
              </select>
            </div>
            <div style={{ display: 'grid', gap: 6, marginTop: 8 }}>
              <input
                placeholder="1. आज का टारगेट क्या था?"
                value={currentDay.target_note}
                onChange={(e) => savePlannerEntry({ target_note: e.target.value })}
              />
              <input
                placeholder="2. अचीव हुआ या नहीं?"
                value={currentDay.achieved_note}
                onChange={(e) => savePlannerEntry({ achieved_note: e.target.value })}
              />
              <input
                placeholder="3. क्या गलती रही?"
                value={currentDay.mistake_note}
                onChange={(e) => savePlannerEntry({ mistake_note: e.target.value })}
              />
            </div>
          </section>
        </>
      )}
    </div>
  );
}

function TestEditor({ test, onSave }) {
  const [correct, setCorrect] = useState(test.correct || 0);
  const [wrong, setWrong] = useState(test.wrong || 0);
  const [total, setTotal] = useState(test.total || 10);

  return (
    <div style={{ padding: 8, border: '1px dashed #64748b', borderRadius: 6, marginBottom: 8 }}>
      <strong>{test.label}</strong> — Current Score: {test.score ?? 'Not attempted'}
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 6 }}>
        <label>Correct <input type="number" value={correct} onChange={(e) => setCorrect(e.target.value)} style={{ width: 64 }} /></label>
        <label>Wrong <input type="number" value={wrong} onChange={(e) => setWrong(e.target.value)} style={{ width: 64 }} /></label>
        <label>Total <input type="number" value={total} onChange={(e) => setTotal(e.target.value)} style={{ width: 64 }} /></label>
        <button onClick={() => onSave(correct, wrong, total)}>Submit & Sync</button>
      </div>
    </div>
  );
}
