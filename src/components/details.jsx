import { useEffect, useMemo, useRef, useState } from "react";
import { C, CARE_HOME_STAGES, INTERACTION_KINDS, INV_STATUS, KIND_META, ORG_META, PAYMENT_STATUS, PAY_VIA, PERSON_ROLES, PKG_COMPATIBILITY, PKG_TYPES, RECURRENCE, RELATIONSHIP_KEYS, RELATIONSHIP_LABELS } from "../lib/constants.js";
import { addDays, deriveReplyAllRecipients, birthdayInfo, classKindKey, contactDateInfo, fmt, fmtDayMonth, fmtMoney, fmtTime, isCountlessPkg, packagePerSessionValue, packageRemaining, plainText, primaryRole, startOfWeek, today, useIsMobile, useLocalStorage, useTypes, workshopShareText } from "../lib/helpers.jsx";
import { Avatar, Btn, ConfirmBtn, Empty, FI, KindBadge, MobileTabBar, Modal, NoteCard, OrgBadge, PageHead, RoleBadge, Row, SourceTag, Tabs } from "./primitives.jsx";
import { AddPersonForm, NoteForm, SendEmailModal } from "./forms.jsx";
import { ClassLog } from "./views.jsx";

// Does this files row hold a picture? Drives thumbnail-vs-chip rendering on a
// to-do. Anything non-image still attaches fine, it just shows as a filename.
const isImageFile = (f) => (f?.mimeType || '').startsWith('image/');

export function ProjectDetail({ project, notes, people, files = [], nav, backInfo,
  sections = [], mode = 'client', onSwitchMode, onSetPersonal,
  onAddSection, onRenameSection, onMoveSection, onDeleteSection, onSetNoteSection,
  onAddTodo, onCompleteNote, onReopenNote, onDeleteNote, onUpdateActionDate, onUpdateNoteText, onSetStatus, onUpdateProject,
  onUploadFile, onGetFileUrl, onRemoveFile }) {
  const isMobile = useIsMobile();
  const [newTodo, setNewTodo] = useState('');
  const [newDate, setNewDate] = useState('');
  // Section the next added to-do goes into ('' = unsectioned). Sticky between
  // adds so a module's lessons can be typed in one after another.
  const [newSection, setNewSection] = useState('');
  const [busy, setBusy] = useState(false);
  const [showCompleted, setShowCompleted] = useState(false);
  const todoInputRef = useRef(null);
  // Name edit: local draft, save on blur/Enter if changed.
  const [editingName, setEditingName] = useState(false);
  const [nameDraft, setNameDraft] = useState(project.name || '');
  useEffect(()=>{ setNameDraft(project.name || ''); setEditingName(false); setNewSection(''); }, [project.id]);
  // Notes field: local draft, save on blur if changed.
  const [notesDraft, setNotesDraft] = useState(project.notes || '');
  useEffect(()=>{ setNotesDraft(project.notes || ''); }, [project.id]);

  // Partial patches are safe: the parent merges them over the current row, so
  // is_personal (and everything else) survives a rename or notes save.
  const saveName = () => {
    const name = nameDraft.trim();
    setEditingName(false);
    if (!name || name === project.name) { setNameDraft(project.name || ''); return; }
    onUpdateProject(project.id, { name });
  };

  // Inline todo-text edit. State hoisted here (not inside todoRow) so the row
  // component stays stateless — defining a stateful component in render would
  // remount it on every parent render and drop the edit mid-type.
  const [editingTodoId, setEditingTodoId] = useState(null);
  const [todoDraft, setTodoDraft] = useState('');
  const startEditTodo = (t) => { setEditingTodoId(t.id); setTodoDraft(t.text); };
  const saveEditTodo = () => {
    const id = editingTodoId;
    setEditingTodoId(null);
    if (id && todoDraft.trim()) onUpdateNoteText(id, todoDraft);
  };
  // Inline todo-date edit: which row's date input is open.
  const [editingDateId, setEditingDateId] = useState(null);

  const personOf = (id) => people.find(p => p.id === id);

  // Project interactions split two ways: to-dos, and journal entries (same
  // table, is_journal=true). Everything to-do shaped below ignores the journal.
  const projectRows = notes.filter(n => n.projectId === project.id);
  const todos = projectRows.filter(n => !n.isJournal);
  const journal = projectRows.filter(n => n.isJournal)
    .sort((a,b) => (b.date||'').localeCompare(a.date||'') || (b.createdAt||'').localeCompare(a.createdAt||''));
  const byDue = (a,b) => (a.actionDate||'9999').localeCompare(b.actionDate||'9999');
  const byDoneDesc = (a,b) => (b.completedAt||b.date||'').localeCompare(a.completedAt||a.date||'');
  const openTodos = todos.filter(t => !t.completed).sort(byDue);
  const doneTodos = todos.filter(t => t.completed).sort(byDoneDesc);

  // ─── Sections ──────────────────────────────────────────────────────────────
  // Ordered groups (course modules, phases). With none, the page renders flat
  // exactly as before. A to-do pointing at a section that no longer exists is
  // treated as unsectioned.
  const sortedSections = useMemo(() => [...sections].sort((a,b) => a.position - b.position), [sections]);
  const sectionIds = useMemo(() => new Set(sortedSections.map(s => s.id)), [sortedSections]);
  const hasSections = sortedSections.length > 0;
  const isUnsectioned = (t) => !(t.sectionId && sectionIds.has(t.sectionId));
  const effectiveNewSection = sectionIds.has(newSection) ? newSection : '';

  const [addingSection, setAddingSection] = useState(false);
  const [sectionDraft, setSectionDraft] = useState('');
  const [sectionBusy, setSectionBusy] = useState(false);
  const [editingSectionId, setEditingSectionId] = useState(null);
  const [sectionNameDraft, setSectionNameDraft] = useState('');
  const [collapsedSections, setCollapsedSections] = useState(() => new Set());
  const toggleSection = (id) => setCollapsedSections(prev => {
    const next = new Set(prev); next.has(id) ? next.delete(id) : next.add(id); return next;
  });
  const saveNewSection = async () => {
    const name = sectionDraft.trim();
    if (!name || sectionBusy) return;
    setSectionBusy(true);
    try {
      await onAddSection(project.id, name);
      setSectionDraft('');   // stay open for rapid entry of several modules
    } finally { setSectionBusy(false); }
  };
  const saveSectionName = () => {
    const id = editingSectionId;
    setEditingSectionId(null);
    const cur = sortedSections.find(s => s.id === id);
    if (id && sectionNameDraft.trim() && cur && sectionNameDraft.trim() !== cur.name) {
      onRenameSection(id, sectionNameDraft);
    }
  };
  // Header "+" on a section: point the add row at that section and focus it.
  const addIntoSection = (sid) => {
    setNewSection(sid);
    setCollapsedSections(prev => { const n = new Set(prev); n.delete(sid); return n; });
    setTimeout(() => todoInputRef.current?.focus(), 0);
  };

  // ─── Attachments (to-dos and journal entries) ──────────────────────────────
  // Both are interactions, so a file attaches via the existing
  // files.interaction_id anchor — no schema change. State lives HERE, not in
  // the row renderers: they are re-created on every parent render, so any state
  // they held would be dropped mid-upload.
  //
  // One hidden <input type="file"> is shared by every row (N inputs would be
  // remounted constantly); attachTargetRef carries which row the picker was
  // opened for, and pickFile sets `accept` per call (images for to-dos, any
  // file for journal entries). It's a ref, not state, so the onChange handler
  // can't read a stale value.
  const [uploadErr, setUploadErr] = useState('');
  const [uploadingId, setUploadingId] = useState(null);
  const [urls, setUrls] = useState({});          // fileId -> signed / blob URL
  const [lightbox, setLightbox] = useState(null); // the file row being viewed
  const attachInputRef = useRef(null);
  const attachTargetRef = useRef(null);
  // Ids we've already asked for a URL for — success or failure. Without this
  // the minting effect would retry a failed file on every render.
  const urlAttempted = useRef(new Set());

  // files rows anchored to any to-do or journal entry in THIS project, grouped
  // by interaction id.
  const attachments = useMemo(() => {
    const ids = new Set(projectRows.map(t => t.id));
    const byRow = {};
    for (const f of files) {
      if (f.interactionId && ids.has(f.interactionId)) {
        (byRow[f.interactionId] = byRow[f.interactionId] || []).push(f);
      }
    }
    return byRow;
  }, [files, notes, project.id]);

  // Mint a viewing URL per IMAGE attachment (thumbnails). The bucket is
  // private, so thumbnails can't just point at a path — signedUrl gives a
  // 1-hour https URL for supabase-store rows (a blob: URL for r2 ones).
  // Non-image files (PDFs etc.) mint lazily when opened. Sequential,
  // best-effort: one failure leaves that thumbnail as a placeholder glyph.
  useEffect(() => {
    if (!onGetFileUrl) return;
    const wanted = [];
    for (const list of Object.values(attachments)) {
      for (const f of list) {
        if (isImageFile(f) && !urlAttempted.current.has(f.id)) { urlAttempted.current.add(f.id); wanted.push(f); }
      }
    }
    if (!wanted.length) return;
    let cancelled = false;
    (async () => {
      for (const f of wanted) {
        try {
          const u = await onGetFileUrl(f);
          if (cancelled) return;
          setUrls(prev => ({ ...prev, [f.id]: u }));
        } catch { /* thumbnail falls back to a placeholder */ }
      }
    })();
    return () => { cancelled = true; };
  }, [attachments, onGetFileUrl]);

  // Drop the URL cache when we navigate to a different project, revoking any
  // blob: URLs so they don't leak for the life of the page.
  useEffect(() => () => {
    setUrls(prev => {
      Object.values(prev).forEach(u => { if (typeof u === 'string' && u.startsWith('blob:')) URL.revokeObjectURL(u); });
      return {};
    });
    urlAttempted.current = new Set();
  }, [project.id]);

  const pickFile = (rowId, accept) => {
    setUploadErr('');
    attachTargetRef.current = rowId;
    if (attachInputRef.current) {
      attachInputRef.current.accept = accept || '';
      attachInputRef.current.value = '';   // so re-picking the same file fires
      attachInputRef.current.click();
    }
  };

  const onAttachChange = async (e) => {
    const file = e.target.files && e.target.files[0];
    const rowId = attachTargetRef.current;
    e.target.value = '';
    if (!file || !rowId || !onUploadFile) return;
    setUploadingId(rowId);
    setUploadErr('');
    try {
      // onUploadFile splices the saved row into the parent's files state, which
      // comes straight back down as the `files` prop — no local bookkeeping.
      await onUploadFile(file, { interactionId: rowId }, '');
    } catch (err) {
      setUploadErr(err?.message || 'Upload failed.');
    } finally {
      setUploadingId(null);
      attachTargetRef.current = null;
    }
  };

  const forgetUrl = (fileId) => {
    setUrls(prev => {
      const next = { ...prev };
      const u = next[fileId];
      if (typeof u === 'string' && u.startsWith('blob:')) URL.revokeObjectURL(u);
      delete next[fileId];
      return next;
    });
    urlAttempted.current.delete(fileId);
  };

  const openAttachment = async (f) => {
    setLightbox(f);
    if (!urls[f.id] && onGetFileUrl) {
      try {
        const u = await onGetFileUrl(f);
        setUrls(prev => ({ ...prev, [f.id]: u }));
      } catch (err) { setUploadErr(err?.message || 'Could not open that file.'); }
    }
  };

  const removeAttachment = async (f) => {
    setLightbox(null);
    forgetUrl(f.id);
    try { await onRemoveFile(f); }
    catch (err) { setUploadErr(err?.message || 'Could not remove that file.'); }
  };

  // Deleting a to-do or journal entry soft-deletes the interaction, which would
  // leave its files anchored to a row nothing can reach — so purge them first.
  // Best-effort: a failed file removal must not block the delete.
  const deleteRow = async (t) => {
    const attached = attachments[t.id] || [];
    for (const f of attached) {
      forgetUrl(f.id);
      try { await onRemoveFile(f); } catch { /* orphan tolerated over a stuck delete */ }
    }
    onDeleteNote(t.id);
  };

  const [justAdded, setJustAdded] = useState(false);
  const addTodo = async () => {
    const text = newTodo.trim();
    if (!text || busy) return;
    setBusy(true);
    try {
      await onAddTodo({
        text, actionDate: newDate || null, projectId: project.id,
        sectionId: effectiveNewSection || null,
        personId: null, kind: 'note', source: 'todo', date: today(), important: false,
      });
      setNewTodo(''); setNewDate('');
      setJustAdded(true);
    } finally { setBusy(false); }
  };
  // Refocus the add-todo input once it re-enables (it's disabled during the
  // async add, so focusing inside addTodo is a no-op). Effect fires after busy
  // clears and the input is interactive again.
  useEffect(() => {
    if (justAdded && !busy) {
      todoInputRef.current?.focus();
      setJustAdded(false);
    }
  }, [justAdded, busy]);

  const saveNotes = () => {
    if (notesDraft === (project.notes || '')) return;
    onUpdateProject(project.id, { notes: notesDraft });
  };

  // ─── Journal ───────────────────────────────────────────────────────────────
  // Dated reflections kept alongside the to-dos. Same interactions table,
  // is_journal=true, source='todo' (satisfies the anchor constraint via
  // project_id). Each entry can carry files (handouts, PDFs, photos).
  const [journalDraft, setJournalDraft] = useState('');
  const [journalDate, setJournalDate] = useState(today());
  const [journalBusy, setJournalBusy] = useState(false);
  const [editingJournalId, setEditingJournalId] = useState(null);
  const [journalEditDraft, setJournalEditDraft] = useState('');
  const addJournal = async () => {
    const text = journalDraft.trim();
    if (!text || journalBusy) return;
    setJournalBusy(true);
    try {
      await onAddTodo({
        text, projectId: project.id, isJournal: true,
        personId: null, kind: 'note', source: 'todo', date: journalDate || today(), important: false,
      });
      setJournalDraft(''); setJournalDate(today());
    } finally { setJournalBusy(false); }
  };
  const saveJournalEdit = () => {
    const id = editingJournalId;
    setEditingJournalId(null);
    if (id && journalEditDraft.trim()) onUpdateNoteText(id, journalEditDraft);
  };

  // Copy open to-dos to clipboard as a bulleted list — project name as a heading,
  // one "• " line per open item, due date appended inline when set. With
  // sections, items are grouped under their section names. Brief "Copied"
  // confirmation on the button via copied state.
  const [copied, setCopied] = useState(false);
  const copyOpenTodos = async () => {
    const line = (t) => `• ${t.text}${t.actionDate ? ` (due ${t.actionDate})` : ''}`;
    let body;
    if (hasSections) {
      const blocks = [];
      const loose = openTodos.filter(isUnsectioned);
      if (loose.length) blocks.push(loose.map(line).join('\n'));
      sortedSections.forEach(s => {
        const items = openTodos.filter(t => t.sectionId === s.id);
        if (items.length) blocks.push(`${s.name}\n${items.map(line).join('\n')}`);
      });
      body = blocks.join('\n\n');
    } else {
      body = openTodos.map(line).join('\n');
    }
    try {
      await navigator.clipboard.writeText(`${project.name}\n${body}`);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch { /* clipboard unavailable — no-op */ }
  };

  const isDone = project.status === 'done';
  const projectIsPersonal = !!project.isPersonal;
  const viewingPersonal = mode === 'personal';
  const inOtherMode = projectIsPersonal !== viewingPersonal;
  const inputStyle = {
    background:C.card, border:`1px solid ${C.border}`, borderRadius:6,
    color:C.text, fontSize:14, padding:'8px 12px', fontFamily:"'Jost',sans-serif", outline:'none',
  };
  const sectionLabelStyle = {color:C.muted, fontSize:11, fontWeight:700, letterSpacing:'1.5px', textTransform:'uppercase'};
  const tinyBtn = {background:'none', border:`1px solid ${C.border}`, color:C.muted, cursor:'pointer', borderRadius:4,
    fontSize:11, padding:'2px 7px', lineHeight:1.3, fontFamily:"'Jost',sans-serif"};

  // Attachment strip for any row. NOT a component (see todoRow note below).
  // Images render as tappable thumbnails; anything else falls back to a
  // filename chip. Both open the same viewer.
  const attachmentStrip = (rowId) => (attachments[rowId] || []).length > 0 && (
    <div style={{display:'flex', gap:6, flexWrap:'wrap', marginTop:8}}>
      {attachments[rowId].map(f => isImageFile(f) ? (
        <div key={f.id} onClick={()=>openAttachment(f)} title={f.filename}
          style={{
            width:56, height:56, flexShrink:0, borderRadius:6, overflow:'hidden',
            border:`1px solid ${C.border}`, background:C.surf, cursor:'pointer',
            display:'flex', alignItems:'center', justifyContent:'center',
          }}>
          {urls[f.id]
            ? <img src={urls[f.id]} alt={f.filename}
                style={{width:'100%', height:'100%', objectFit:'cover', display:'block'}} />
            : <span style={{color:C.muted, fontSize:15, opacity:0.7}}>🖼</span>}
        </div>
      ) : (
        <span key={f.id} onClick={()=>openAttachment(f)} title={f.filename}
          style={{
            color:C.muted, fontSize:11, cursor:'pointer', border:`1px solid ${C.border}`,
            borderRadius:10, padding:'2px 8px', maxWidth:200, overflow:'hidden',
            textOverflow:'ellipsis', whiteSpace:'nowrap',
          }}>
          📎 {f.filename}
        </span>
      ))}
    </div>
  );

  // NOT a component — a plain function returning JSX, called as todoRow(t).
  // As a component it was re-created on every parent render, so React saw a new
  // element *type* each keystroke, unmounted the row and mounted a fresh
  // <input>; autoFocus then re-fired and dropped the caret at the end of the
  // text. Called as a function, React only ever sees the stable <div> tree and
  // the input node survives. It holds no hooks, so this is safe.
  const todoRow = (t) => {
    const person = personOf(t.personId);
    const overdue = !t.completed && t.actionDate && t.actionDate < today();
    return (
      <div key={t.id} style={{display:'flex', alignItems:'flex-start', gap:12, background:C.card, border:`1px solid ${C.border}`, borderRadius:8, padding:'12px 14px'}}>
        <div onClick={()=> t.completed ? onReopenNote(t.id) : onCompleteNote(t.id)}
          title={t.completed?'Reopen':'Mark done'}
          style={{
            width:18, height:18, flexShrink:0, marginTop:1, borderRadius:4, cursor:'pointer',
            border:`1.5px solid ${t.completed?C.green:C.muted}`, background:t.completed?C.green:'transparent',
            color:'#0a1408', display:'flex', alignItems:'center', justifyContent:'center', fontSize:12, fontWeight:700,
          }}>
          {t.completed ? '✓' : ''}
        </div>
        <div style={{flex:1, minWidth:0}}>
          {editingTodoId === t.id ? (
            <input
              autoFocus
              value={todoDraft}
              onChange={e=>setTodoDraft(e.target.value)}
              onBlur={saveEditTodo}
              onKeyDown={e=>{ if(e.key==='Enter'){ e.preventDefault(); saveEditTodo(); } if(e.key==='Escape'){ setEditingTodoId(null); } }}
              style={{
                width:'100%', background:C.surf, border:`1px solid ${C.gold}88`, borderRadius:4,
                color:C.text, fontSize:13.5, lineHeight:1.5, padding:'4px 8px',
                fontFamily:"'Jost',sans-serif", outline:'none',
              }}
            />
          ) : (
            <div onClick={()=> !t.completed && startEditTodo(t)}
              title={t.completed ? '' : 'Click to edit'}
              style={{color:t.completed?C.muted:C.text, fontSize:13.5, lineHeight:1.5, textDecoration:t.completed?'line-through':'none', cursor:t.completed?'default':'text'}}>
              {t.text}
            </div>
          )}
          <div style={{display:'flex', gap:10, flexWrap:'wrap', marginTop:4, alignItems:'center'}}>
            {editingDateId === t.id ? (
              <input
                type="date"
                autoFocus
                defaultValue={t.actionDate || ''}
                onChange={e=>{ onUpdateActionDate(t.id, e.target.value || null); }}
                onBlur={()=>setEditingDateId(null)}
                onKeyDown={e=>{ if(e.key==='Enter'||e.key==='Escape') setEditingDateId(null); }}
                style={{
                  background:C.surf, border:`1px solid ${C.gold}88`, borderRadius:4,
                  color:C.text, fontSize:11, padding:'2px 6px', fontFamily:"'Jost',sans-serif", outline:'none',
                }}
              />
            ) : t.actionDate ? (
              <span onClick={()=> !t.completed && setEditingDateId(t.id)}
                title={t.completed ? '' : 'Click to change date'}
                style={{color:overdue?C.red:C.muted, fontSize:11, cursor:t.completed?'default':'pointer'}}>
                {overdue ? 'Overdue · ' : ''}{fmt(t.actionDate)}
              </span>
            ) : !t.completed ? (
              <span onClick={()=>setEditingDateId(t.id)}
                title="Add a date"
                style={{color:C.muted, fontSize:11, cursor:'pointer', opacity:0.65}}>
                + date
              </span>
            ) : null}
            {person && (
              <span onClick={()=>nav('person_detail',{personId:person.id})}
                style={{color:C.gold, fontSize:11, cursor:'pointer'}}>
                ◉ {person.name}
              </span>
            )}
            {!t.completed && onUploadFile && (
              <span onClick={()=>uploadingId===t.id ? null : pickFile(t.id, 'image/*')}
                title="Attach an image"
                style={{color:uploadingId===t.id?C.gold:C.muted, fontSize:11, cursor:uploadingId===t.id?'default':'pointer', opacity:uploadingId===t.id?1:0.65}}>
                {uploadingId===t.id ? 'Uploading…' : '+ image'}
              </span>
            )}
            {/* Move between sections. A native select keeps it thumb-friendly
                on mobile; styled down to read as quiet meta text. */}
            {hasSections && !t.completed && onSetNoteSection && (
              <select value={isUnsectioned(t) ? '' : t.sectionId}
                onChange={e=>onSetNoteSection(t.id, e.target.value || null)}
                title="Move to section"
                style={{background:'transparent', border:'none', color:C.muted, fontSize:11, opacity:0.75,
                  cursor:'pointer', fontFamily:"'Jost',sans-serif", outline:'none', maxWidth:170, padding:0}}>
                <option value="">▸ No section</option>
                {sortedSections.map(s => <option key={s.id} value={s.id}>▸ {s.name}</option>)}
              </select>
            )}
          </div>
          {attachmentStrip(t.id)}
        </div>
        <div style={{flexShrink:0}}>
          <ConfirmBtn idleLabel="✕" armedLabel="Delete" variant="danger" small
            title="Delete to-do" onConfirm={()=>deleteRow(t)} />
        </div>
      </div>
    );
  };

  // One section: header (collapse · name · progress · controls) then its
  // to-dos — open first, then completed ones struck through, so a finished
  // module still reads as a record of what it covered. Plain function, same
  // reason as todoRow.
  const sectionBlock = (s, idx) => {
    const items = todos.filter(t => t.sectionId === s.id);
    const open = items.filter(t => !t.completed).sort(byDue);
    const done = items.filter(t => t.completed).sort(byDoneDesc);
    const total = items.length;
    const pct = total ? Math.round((done.length / total) * 100) : 0;
    const collapsed = collapsedSections.has(s.id);
    const complete = total > 0 && done.length === total;
    return (
      <div key={s.id} style={{marginTop:18}}>
        <div style={{display:'flex', alignItems:'center', gap:8, marginBottom:collapsed?0:10, minHeight:26}}>
          <span onClick={()=>toggleSection(s.id)} title={collapsed?'Expand':'Collapse'}
            style={{color:C.muted, fontSize:9, cursor:'pointer', width:12, flexShrink:0, userSelect:'none',
              transition:'transform 0.18s', transform:collapsed?'rotate(-90deg)':'rotate(0deg)', display:'inline-flex'}}>▾</span>
          {editingSectionId === s.id ? (
            <input autoFocus value={sectionNameDraft}
              onChange={e=>setSectionNameDraft(e.target.value)}
              onBlur={saveSectionName}
              onKeyDown={e=>{ if(e.key==='Enter'){ e.preventDefault(); saveSectionName(); } if(e.key==='Escape') setEditingSectionId(null); }}
              style={{...inputStyle, fontSize:13, padding:'3px 8px', flex:'1 1 160px', minWidth:0}} />
          ) : (
            <span onClick={()=>{ if(isDone) return; setEditingSectionId(s.id); setSectionNameDraft(s.name); }}
              title={isDone ? '' : 'Click to rename'}
              style={{...sectionLabelStyle, color:complete?C.green:C.gold, cursor:isDone?'default':'text',
                flex:'1 1 auto', minWidth:0, whiteSpace:'nowrap', overflow:'hidden', textOverflow:'ellipsis'}}>
              {complete ? '✓ ' : ''}{s.name}
            </span>
          )}
          {total > 0 && (
            <div style={{display:'flex', alignItems:'center', gap:6, flexShrink:0}}>
              {!isMobile && (
                <div style={{width:60, height:4, background:C.surf, borderRadius:2, overflow:'hidden'}}>
                  <div style={{width:`${pct}%`, height:'100%', background:complete?C.green:C.gold}} />
                </div>
              )}
              <span style={{color:C.muted, fontSize:11}}>{done.length}/{total}</span>
            </div>
          )}
          {!isDone && (
            <div style={{display:'flex', gap:4, alignItems:'center', flexShrink:0}}>
              <button onClick={()=>addIntoSection(s.id)} title="Add a to-do to this section" style={{...tinyBtn, color:C.gold}}>+</button>
              <button onClick={()=>onMoveSection(s.id, -1)} disabled={idx===0} title="Move up"
                style={{...tinyBtn, opacity:idx===0?0.3:1, cursor:idx===0?'default':'pointer'}}>↑</button>
              <button onClick={()=>onMoveSection(s.id, +1)} disabled={idx===sortedSections.length-1} title="Move down"
                style={{...tinyBtn, opacity:idx===sortedSections.length-1?0.3:1, cursor:idx===sortedSections.length-1?'default':'pointer'}}>↓</button>
              <ConfirmBtn idleLabel="✕" armedLabel="Delete section" variant="ghost" small
                title="Delete section — its to-dos are kept and move to No section" onConfirm={()=>onDeleteSection(s.id)} />
            </div>
          )}
        </div>
        {!collapsed && (
          total === 0 ? (
            <div style={{color:C.muted, fontSize:12.5, fontStyle:'italic', padding:'2px 20px'}}>Nothing in this section yet.</div>
          ) : (
            <div style={{display:'flex', flexDirection:'column', gap:8}}>
              {open.map(t => todoRow(t))}
              {done.map(t => todoRow(t))}
            </div>
          )
        )}
      </div>
    );
  };

  // Journal entry. Plain function, same reason as todoRow.
  const journalRow = (j) => (
    <div key={j.id} style={{background:C.card, border:`1px solid ${C.border}`, borderLeft:`3px solid ${C.gold}66`, borderRadius:'0 8px 8px 0', padding:'12px 14px'}}>
      <div style={{display:'flex', alignItems:'center', gap:10, marginBottom:6, flexWrap:'wrap'}}>
        <span style={{color:C.gold, fontSize:11, fontWeight:600, letterSpacing:'0.4px'}}>{fmt(j.date)}</span>
        {onUploadFile && (
          <span onClick={()=>uploadingId===j.id ? null : pickFile(j.id, '')}
            title="Attach a file (PDF, doc, image…)"
            style={{color:uploadingId===j.id?C.gold:C.muted, fontSize:11, cursor:uploadingId===j.id?'default':'pointer', opacity:uploadingId===j.id?1:0.65}}>
            {uploadingId===j.id ? 'Uploading…' : '+ file'}
          </span>
        )}
        <div style={{marginLeft:'auto'}}>
          <ConfirmBtn idleLabel="✕" armedLabel="Delete entry" variant="danger" small
            title="Delete journal entry" onConfirm={()=>deleteRow(j)} />
        </div>
      </div>
      {editingJournalId === j.id ? (
        <div>
          <textarea autoFocus value={journalEditDraft}
            onChange={e=>setJournalEditDraft(e.target.value)}
            onKeyDown={e=>{ if(e.key==='Enter' && (e.metaKey||e.ctrlKey)){ e.preventDefault(); saveJournalEdit(); } if(e.key==='Escape') setEditingJournalId(null); }}
            rows={Math.min(14, Math.max(3, journalEditDraft.split('\n').length + 1))}
            style={{...inputStyle, width:'100%', resize:'vertical', lineHeight:1.6, fontSize:13.5, boxSizing:'border-box'}} />
          <div style={{display:'flex', justifyContent:'flex-end', gap:8, marginTop:8}}>
            <Btn variant="ghost" small onClick={()=>setEditingJournalId(null)}>Cancel</Btn>
            <Btn small onClick={saveJournalEdit} disabled={!journalEditDraft.trim()}>Save</Btn>
          </div>
        </div>
      ) : (
        <div onClick={()=>{ setEditingJournalId(j.id); setJournalEditDraft(j.text || ''); }} title="Click to edit"
          style={{color:C.text, fontSize:13.5, lineHeight:1.65, whiteSpace:'pre-wrap', wordBreak:'break-word', cursor:'text'}}>
          {j.text}
        </div>
      )}
      {attachmentStrip(j.id)}
    </div>
  );

  const unsectionedOpen = openTodos.filter(isUnsectioned);
  const unsectionedDone = doneTodos.filter(isUnsectioned);
  const completedGroup = hasSections ? unsectionedDone : doneTodos;
  const totalCount = todos.length;
  const doneCount = doneTodos.length;

  return (
    <div style={{padding: isMobile ? '12px 12px 24px' : '24px 32px', maxWidth:760}}>
      <PageHead back={backInfo ? backInfo.label : 'Projects'} onBack={()=>nav('projects')} sticky
        subInfo={isDone ? 'completed' : `${openTodos.length} open`}
        action={
          <div style={{display:'flex', gap:8, alignItems:'center', flexWrap:'wrap', justifyContent:'flex-end'}}>
            {openTodos.length > 0 && (
              <Btn variant="ghost" small onClick={copyOpenTodos}>{copied ? 'Copied ✓' : 'Copy'}</Btn>
            )}
            {onSetPersonal && (
              <Btn variant="ghost" small onClick={()=>onSetPersonal(project.id, !projectIsPersonal)}>
                {projectIsPersonal ? '⇄ Business' : '⇄ Personal'}
              </Btn>
            )}
            {isDone
              ? <Btn variant="ghost" small onClick={()=>onSetStatus(project.id,'active')}>Reopen</Btn>
              : <Btn variant="secondary" small onClick={()=>onSetStatus(project.id,'done')}>Mark done</Btn>}
          </div>
        }>
        {editingName ? (
          <input
            autoFocus
            value={nameDraft}
            onChange={e=>setNameDraft(e.target.value)}
            onBlur={saveName}
            onKeyDown={e=>{ if(e.key==='Enter'){ e.preventDefault(); saveName(); } if(e.key==='Escape'){ setNameDraft(project.name||''); setEditingName(false); } }}
            style={{
              background:'transparent', border:'none', borderBottom:`2px solid ${C.gold}88`,
              color:'inherit', font:'inherit', outline:'none', padding:0, width:'100%', maxWidth:520,
            }}
          />
        ) : (
          <span onClick={()=>setEditingName(true)} title="Click to rename"
            style={{cursor:'pointer'}}>
            {project.name}
          </span>
        )}
      </PageHead>

      {/* The project lives in the other record system — either it was just
          moved, or it was reached via a link. Offer the hop across. */}
      {inOtherMode && (
        <div style={{display:'flex', alignItems:'center', gap:10, flexWrap:'wrap', background:C.surf, border:`1px solid ${C.border}`,
          borderRadius:6, padding:'8px 12px', fontSize:12.5, color:C.muted, marginBottom:14}}>
          <span>This project lives in <strong style={{color:C.text}}>{projectIsPersonal ? 'Personal' : 'Business'}</strong>, so it won't show in this mode's Projects list.</span>
          {onSwitchMode && (
            <span onClick={()=>onSwitchMode(projectIsPersonal ? 'personal' : 'client')}
              style={{color:C.gold, cursor:'pointer', whiteSpace:'nowrap'}}>
              Switch to {projectIsPersonal ? 'Personal' : 'Business'} →
            </span>
          )}
        </div>
      )}

      {uploadErr && (
        <div onClick={()=>setUploadErr('')} title="Dismiss"
          style={{background:'#2a1313', border:`1px solid ${C.red}44`, color:C.red, borderRadius:6, padding:'8px 12px', fontSize:12, marginBottom:14, cursor:'pointer'}}>
          {uploadErr}
        </div>
      )}

      {/* Overall progress — only once the project is structured into sections,
          so plain to-do lists look exactly as before. */}
      {hasSections && totalCount > 0 && (
        <div style={{display:'flex', alignItems:'center', gap:12, marginBottom:18}}>
          <div style={{flex:1, height:5, background:C.surf, borderRadius:3, overflow:'hidden'}}>
            <div style={{width:`${Math.round((doneCount/totalCount)*100)}%`, height:'100%', background:doneCount===totalCount?C.green:C.gold, transition:'width 0.3s'}} />
          </div>
          <span style={{color:C.muted, fontSize:12, flexShrink:0}}>{doneCount} of {totalCount} done</span>
        </div>
      )}

      {/* Add a to-do */}
      {!isDone && (
        <div style={{display:'flex', gap:8, marginBottom:20, flexWrap:'wrap'}}>
          <input value={newTodo} disabled={busy} ref={todoInputRef}
            onChange={e=>setNewTodo(e.target.value)}
            onKeyDown={e=>{ if(e.key==='Enter') addTodo(); }}
            placeholder={effectiveNewSection ? `Add to ${sortedSections.find(s=>s.id===effectiveNewSection)?.name || 'section'}…` : 'Add a to-do…'}
            style={{...inputStyle, flex:'1 1 240px'}}
            onFocus={e=>e.currentTarget.style.borderColor=C.gold+'88'}
            onBlur={e=>e.currentTarget.style.borderColor=C.border} />
          {hasSections && (
            <select value={effectiveNewSection} disabled={busy}
              onChange={e=>setNewSection(e.target.value)}
              title="Section"
              style={{...inputStyle, fontSize:13, width:'auto', maxWidth:200, cursor:'pointer'}}>
              <option value="">No section</option>
              {sortedSections.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          )}
          <input type="date" value={newDate} disabled={busy}
            onChange={e=>setNewDate(e.target.value)}
            style={{...inputStyle, fontSize:13, width:'auto'}} />
          <Btn small onClick={addTodo} disabled={!newTodo.trim()||busy}>{busy?'Adding…':'Add'}</Btn>
        </div>
      )}

      {/* To-dos: flat when there are no sections (unchanged), grouped when
          there are. */}
      {!hasSections ? (
        openTodos.length === 0 && doneTodos.length === 0 ? (
          <Empty text="No to-dos in this project yet." />
        ) : (
          <div style={{display:'flex', flexDirection:'column', gap:10}}>
            {openTodos.map(t => todoRow(t))}
            {openTodos.length === 0 && !isDone && (
              <div style={{color:C.muted, fontSize:13, fontStyle:'italic', padding:'4px 2px'}}>All to-dos complete.</div>
            )}
          </div>
        )
      ) : (
        <>
          {unsectionedOpen.length > 0 && (
            <div>
              <div style={{...sectionLabelStyle, marginBottom:10}}>No section</div>
              <div style={{display:'flex', flexDirection:'column', gap:8}}>
                {unsectionedOpen.map(t => todoRow(t))}
              </div>
            </div>
          )}
          {sortedSections.map((s, i) => sectionBlock(s, i))}
        </>
      )}

      {/* Add a section */}
      {!isDone && onAddSection && (
        <div style={{marginTop:hasSections?18:14}}>
          {addingSection ? (
            <div style={{display:'flex', gap:8, alignItems:'center', flexWrap:'wrap'}}>
              <input autoFocus value={sectionDraft} disabled={sectionBusy}
                onChange={e=>setSectionDraft(e.target.value)}
                onKeyDown={e=>{ if(e.key==='Enter') saveNewSection(); if(e.key==='Escape'){ setAddingSection(false); setSectionDraft(''); } }}
                placeholder="Section name — e.g. Module 1: Foundations"
                style={{...inputStyle, fontSize:13, flex:'1 1 220px'}} />
              <Btn small onClick={saveNewSection} disabled={!sectionDraft.trim()||sectionBusy}>{sectionBusy?'Adding…':'Add section'}</Btn>
              <Btn variant="ghost" small onClick={()=>{ setAddingSection(false); setSectionDraft(''); }}>Done</Btn>
            </div>
          ) : (
            <span onClick={()=>setAddingSection(true)}
              style={{color:C.muted, fontSize:12, cursor:'pointer', opacity:0.8}}
              onMouseEnter={e=>e.currentTarget.style.color=C.gold}
              onMouseLeave={e=>e.currentTarget.style.color=C.muted}>
              + Add section{hasSections ? '' : ' (group to-dos into modules or phases)'}
            </span>
          )}
        </div>
      )}

      {/* Completed todos (collapsed). With sections, only unsectioned ones land
          here — sectioned ones stay under their section. */}
      {completedGroup.length > 0 && (
        <div style={{marginTop:22}}>
          <div onClick={()=>setShowCompleted(s=>!s)}
            style={{...sectionLabelStyle, display:'flex', alignItems:'center', gap:8, cursor:'pointer', marginBottom:12, userSelect:'none'}}>
            <span style={{fontSize:9, transition:'transform 0.18s', transform:showCompleted?'rotate(0deg)':'rotate(-90deg)', display:'inline-flex'}}>▾</span>
            Completed{hasSections ? ' · no section' : ''} · {completedGroup.length}
          </div>
          {showCompleted && (
            <div style={{display:'flex', flexDirection:'column', gap:10}}>
              {completedGroup.map(t => todoRow(t))}
            </div>
          )}
        </div>
      )}

      {/* Journal — dated reflections, each able to carry files. */}
      <div style={{marginTop:32}}>
        <div style={{...sectionLabelStyle, marginBottom:10}}>Journal{journal.length ? ` · ${journal.length}` : ''}</div>
        <div style={{background:C.surf, border:`1px solid ${C.border}`, borderRadius:8, padding:10, marginBottom:12}}>
          <textarea value={journalDraft} disabled={journalBusy}
            onChange={e=>setJournalDraft(e.target.value)}
            onKeyDown={e=>{ if(e.key==='Enter' && (e.metaKey||e.ctrlKey)){ e.preventDefault(); addJournal(); } }}
            rows={3} placeholder="What did you learn, notice or question?"
            style={{...inputStyle, width:'100%', resize:'vertical', lineHeight:1.6, fontSize:13.5, boxSizing:'border-box'}} />
          <div style={{display:'flex', gap:8, justifyContent:'flex-end', alignItems:'center', marginTop:8, flexWrap:'wrap'}}>
            <input type="date" value={journalDate} disabled={journalBusy}
              onChange={e=>setJournalDate(e.target.value)}
              style={{...inputStyle, fontSize:12, padding:'5px 8px', width:'auto'}} />
            <Btn small onClick={addJournal} disabled={!journalDraft.trim()||journalBusy}>{journalBusy?'Saving…':'Add entry'}</Btn>
          </div>
        </div>
        {journal.length > 0 ? (
          <div style={{display:'flex', flexDirection:'column', gap:10}}>
            {journal.map(j => journalRow(j))}
          </div>
        ) : (
          <div style={{color:C.muted, fontSize:12.5, fontStyle:'italic', padding:'2px 2px'}}>No entries yet.</div>
        )}
      </div>

      {/* Project notes */}
      <div style={{marginTop:28}}>
        <div style={{...sectionLabelStyle, marginBottom:10}}>Notes</div>
        <textarea value={notesDraft}
          onChange={e=>setNotesDraft(e.target.value)}
          onBlur={saveNotes}
          rows={5} placeholder="Anything worth keeping about this project…"
          style={{...inputStyle, width:'100%', resize:'vertical', lineHeight:1.6, boxSizing:'border-box'}} />
      </div>

      {/* One picker for every row — see attachTargetRef above. `accept` is set
          per open by pickFile: image/* for to-dos (camera + photo library on
          iOS), anything for journal entries. */}
      <input ref={attachInputRef} type="file" accept="image/*"
        onChange={onAttachChange} style={{display:'none'}} />

      {lightbox && (
        <Modal wide title={lightbox.filename || 'Attachment'} onClose={()=>setLightbox(null)}>
          {isImageFile(lightbox) && urls[lightbox.id] ? (
            <img src={urls[lightbox.id]} alt={lightbox.filename}
              style={{maxWidth:'100%', maxHeight:'60vh', display:'block', margin:'0 auto', borderRadius:6}} />
          ) : urls[lightbox.id] ? (
            <div style={{color:C.muted, fontSize:13, textAlign:'center', padding:'18px 0'}}>
              <a href={urls[lightbox.id]} target="_blank" rel="noreferrer"
                style={{color:C.gold}}>Open {lightbox.filename}</a>
            </div>
          ) : (
            <div style={{color:C.muted, fontSize:13, textAlign:'center', padding:'18px 0'}}>Loading…</div>
          )}
          <div style={{display:'flex', justifyContent:'space-between', alignItems:'center', marginTop:16, gap:10}}>
            <span style={{color:C.muted, fontSize:11}}>
              {lightbox.sizeBytes ? `${(lightbox.sizeBytes/1048576).toFixed(1)} MB` : ''}
            </span>
            <ConfirmBtn idleLabel="Remove" armedLabel="Delete file" variant="danger" small
              title="Remove this file" onConfirm={()=>removeAttachment(lightbox)} />
          </div>
        </Modal>
      )}
    </div>
  );
}


// Small notepad icon shown on a booking/class row when that session has notes
// attached. Desktop: hovering shows the note text in a floating tooltip.
// Everywhere: clicking the icon calls onToggle so the parent row can expand
// inline to reveal the full note(s) — no navigation away (Jesse's preference).
// `count` drives an optional little badge; `expanded` flips the icon's tint so
// it reads as "open". The click is stopPropagation'd by the parent wrapper so
// it never triggers the row's own navigate-on-click.

export function NoteIndicator({ count, expanded, onToggle, previewText }) {
  if (!count) return null;
  // Hover preview uses the NATIVE title attribute rather than a positioned
  // element: a custom absolute tooltip gets clipped by any ancestor with
  // overflow:auto/hidden (e.g. the scrollable BOOKINGS list on a contact card),
  // which was cutting the note in half. The native title is never clipped.
  // The full note is always reachable by tapping the icon to expand the row.
  const hint = previewText ? (previewText.length>180 ? previewText.slice(0,177)+'…' : previewText) : '';
  return (
    <span
      onClick={(e)=>{ e.stopPropagation(); onToggle && onToggle(); }}
      title={hint}
      style={{
        position:'relative', display:'inline-flex', alignItems:'center', gap:3,
        cursor:'pointer', flexShrink:0,
        color: expanded ? C.gold : C.muted,
        fontSize:14, lineHeight:1, userSelect:'none',
      }}>
      <span style={{opacity: expanded?1:0.8}}>🗒️</span>
      {count>1 && <span style={{fontSize:10,opacity:0.7}}>{count}</span>}
    </span>
  );
}

// ─── SESSION NOTE ROW ─────────────────────────────────────────────────────────
// A class/session row that expands inline to reveal its note(s) when the notepad
// icon is tapped. Hoisted to module level (not nested in OrgDetail) so it has a
// stable component identity — a nested definition gets a new identity on every
// parent render, which remounts the row and was swallowing the expand toggle.
// All state is owned by the parent and passed in: `notesList` is the resolved
// notes for this session, `open`/`onToggle` drive expansion.

export function SessionNoteRow({ c, notesList, open, onToggle, nav }) {
  const cnt = notesList.length;
  const preview = notesList[0]?.text || '';
  return (
    <div style={{borderBottom:`1px solid ${C.border}`}}>
      <Row onClick={()=>nav('class_detail',{classId:c.id})} style={{borderBottom:'none'}}>
        <div style={{flex:1}}><div style={{color:C.text,fontSize:14,fontWeight:500}}>{c.name}{c.seriesId&&<span style={{color:C.muted,fontSize:11,marginLeft:6}}>↻</span>}</div><div style={{color:C.muted,fontSize:12}}>{fmt(c.date)} · {c.location}</div></div>
        <NoteIndicator count={cnt} expanded={open} previewText={preview} onToggle={onToggle} />
        {c.rate>0&&<div style={{color:C.muted,fontSize:13}}>{fmtMoney(c.rate)}</div>}
      </Row>
      {open && cnt>0 && (
        <div style={{background:C.surf,padding:'10px 20px 12px'}} onClick={e=>e.stopPropagation()}>
          {notesList.map(n=>(
            <div key={n.id} style={{display:'flex',gap:8,padding:'6px 0',color:C.text,fontSize:13,lineHeight:1.6}}>
              <span style={{opacity:0.7,flexShrink:0}}>{n._reflection?'📔':(INTERACTION_KINDS[n.kind]||INTERACTION_KINDS.note).icon}</span>
              <span>{n.text}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// ─── ORG LIST / DETAIL ────────────────────────────────────────────────────────

export function OrgDetail({ org, people, classes, invoices, notes=[], contactDates=[], nav, backInfo, onEdit, onAddPerson, onAddClass, onCreateInvoice, onEditInvoice, onUpdateInvoiceStatus, onAddToCalendar, onToggleImportant, onClearAction, onReopenNote, onDeleteNote, onUpdateActionDate, onAddContactDate, onUpdateContactDate, onRemoveContactDate, links=[], onAddLink, onUpdateLink, onDeleteLink, onToggleLinkStar }) {
  const isMobile = useIsMobile();
  const { orgTypes, personRoles } = useTypes();
  // Persisted so the org page reopens on the last-viewed tab (sticky, per-device).
  const [tab, setTab] = useLocalStorage('felt.orgDetail.tab', 'people');
  const m = orgTypes[org.type] || ORG_META[org.type] || { label:'Organisation', color:C.muted, bg:C.surf };
  const op=people.filter(p=>p.orgId===org.id);
  const oc=classes.filter(c=>c.orgId===org.id).sort((a,b)=>b.date.localeCompare(a.date));
  const oi=invoices.filter(i=>i.orgId===org.id).sort((a,b)=>b.issueDate.localeCompare(a.issueDate));
  // Any organisation can be invoiced (yoga studios, schools, U3A, custom types…)
  // except personal-record orgs (family/friends). An org that already has
  // invoices always shows the tab, so nothing ever becomes unreachable.
  const showInvoices = org.type !== 'personal' || oi.length > 0;

  // ── Member notes. There's no org_id on interactions, so an org's notes are
  // derived: every note belonging to one of this org's people. We attach the
  // person (for the "whose note" line + role filtering + click-through) and
  // sort newest-first. booking/payment are transactional, excluded here.
  const memberIds = useMemo(()=>new Set(op.map(p=>p.id)), [op]);
  const memberById = useMemo(()=>Object.fromEntries(op.map(p=>[p.id,p])), [op]);
  const orgNotes = useMemo(()=> notes
    .filter(n => n.personId && memberIds.has(n.personId) && !['booking','payment'].includes(n.kind))
    .map(n => ({ ...n, _person: memberById[n.personId] }))
    .sort((a,b)=>new Date(b.date)-new Date(a.date))
  , [notes, memberIds, memberById]);

  // Role filter for the notes tab — populated dynamically from the roles
  // actually present on this org's members (design decision #26), plus 'all'.
  const [noteRole, setNoteRole] = useState('all');
  const memberRoles = useMemo(()=>[...new Set(op.flatMap(p=>p.roles||[]))].sort(), [op]);
  const roleLabel = r => (personRoles[r]||PERSON_ROLES[r])?.label || r;
  const effectiveRole = (noteRole!=='all' && !memberRoles.includes(noteRole)) ? 'all' : noteRole;
  const visibleNotes = effectiveRole==='all' ? orgNotes : orgNotes.filter(n => (n._person?.roles||[]).includes(effectiveRole));

  // ── People tab: role quick-filter + name search. Role chips are built from
  // the roles actually present on this org's members (reuses memberRoles).
  const [peopleRole, setPeopleRole] = useState('all');
  const [peopleQuery, setPeopleQuery] = useState('');
  const effectivePeopleRole = (peopleRole!=='all' && !memberRoles.includes(peopleRole)) ? 'all' : peopleRole;
  const visiblePeople = useMemo(()=>{
    const q = peopleQuery.trim().toLowerCase();
    return op.filter(p =>
      (effectivePeopleRole==='all' || (p.roles||[]).includes(effectivePeopleRole)) &&
      (!q || (p.name||'').toLowerCase().includes(q))
    );
  }, [op, effectivePeopleRole, peopleQuery]);

  // ── Invoice status filter. Chips for 'all' + each status present on this
  // org's invoices (hides empty ones, same idea as the comms chips).
  const [invStatus, setInvStatus] = useState('all');
  const invStatuses = useMemo(()=>[...new Set(oi.map(i=>i.status))], [oi]);
  const effectiveInvStatus = (invStatus!=='all' && !invStatuses.includes(invStatus)) ? 'all' : invStatus;
  const visibleInvoices = effectiveInvStatus==='all' ? oi : oi.filter(i=>i.status===effectiveInvStatus);

  // ── Events grouping for the classes tab: List (flat) / Week / Month.
  const [eventsView, setEventsView] = useState('list');
  // List-view time filter: all | upcoming | past. Keeps the filter row to a
  // single 3-way toggle rather than a chip per period. Only applies to List;
  // the calendars are navigable by period already.
  const [whenFilter, setWhenFilter] = useState('all');
  // What counts as a "note" on a session, for the booking-row indicator:
  //   (1) interaction notes anchored to that class (session_id == classId), and
  //   (2) the session's own reflection (cls.reflection — the Class Log text).
  // Reflection is folded in as a synthetic entry so it renders in the inline
  // expansion exactly like a real note. This is why Chaim's sessions light up:
  // his session content lives in reflections, not as classId-anchored notes.
  const interactionNotesByClass = useMemo(()=>{
    const map = {};
    notes.forEach(n => { if(n.classId && !['booking','payment'].includes(n.kind)) (map[n.classId]||(map[n.classId]=[])).push(n); });
    return map;
  }, [notes]);
  const sessionNotes = (c) => {
    const list = [...(interactionNotesByClass[c.id]||[])];
    if (c.reflection && c.reflection.trim()) {
      list.unshift({ id:`reflection-${c.id}`, kind:'note', text:c.reflection, _reflection:true });
    }
    return list;
  };
  // Calendar state: an anchor date that the Weekly/Monthly views page through.
  // List view ignores it (shows the flat newest-first list).
  const [calAnchor, setCalAnchor] = useState(()=>today());
  // Index this org's classes by date string for O(1) day lookups in the grid.
  const classesByDate = useMemo(()=>{
    const map = {};
    oc.forEach(c=>{ (map[c.date]||(map[c.date]=[])).push(c); });
    // Within a day, order by time so the calendar reads top-to-bottom chronologically.
    Object.values(map).forEach(list=>list.sort((a,b)=>(a.time||'').localeCompare(b.time||'')));
    return map;
  }, [oc]);

  // List view: bundle classes month-by-month (newest month first; oc is already
  // sorted newest-first so insertion order gives us that for free). Respects the
  // when-filter (all/upcoming/past) — today counts as upcoming.
  const listByMonth = useMemo(()=>{
    const todayStr = today();
    const src = whenFilter==='upcoming' ? oc.filter(c=>c.date>=todayStr)
              : whenFilter==='past' ? oc.filter(c=>c.date<todayStr)
              : oc;
    const buckets = new Map(); // 'YYYY-MM' -> { label, items }
    src.forEach(c=>{
      const d = new Date(c.date+'T12:00');
      const key = `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}`;
      if(!buckets.has(key)) buckets.set(key, { label: d.toLocaleDateString('en-GB',{month:'long',year:'numeric'}), items: [] });
      buckets.get(key).items.push(c);
    });
    // Upcoming reads more naturally soonest-first (ascending); past/all stay
    // newest-first. Sort the buckets and their items accordingly.
    const entries = [...buckets.entries()];
    if (whenFilter==='upcoming') {
      entries.sort((a,b)=>a[0].localeCompare(b[0]));
      entries.forEach(([,v])=>v.items.sort((a,b)=>a.date.localeCompare(b.date)));
    }
    return entries.map(([key,v])=>({key,...v}));
  }, [oc, whenFilter]);

  // Which booking/class rows are expanded to show their note(s) inline.
  const [expandedNotes, setExpandedNotes] = useState(()=>new Set());
  const toggleExpand = (cid) => setExpandedNotes(s=>{ const n=new Set(s); n.has(cid)?n.delete(cid):n.add(cid); return n; });
  // Calendar note reveal: clicking a pill's 🗒️ selects that class and shows its
  // note(s) in a panel beneath the grid (cells are too small to expand inline).
  // Clicking the same icon again clears it. Toggling calendar view/period clears.
  const [calNoteClassId, setCalNoteClassId] = useState(null);
  const toggleCalNote = (cid) => setCalNoteClassId(prev => prev===cid ? null : cid);

  // A single class as it appears inside a calendar day cell: a compact pill.
  // Pill body click opens the class; the 🗒️ (when the session has notes) instead
  // toggles a note panel below the grid — no navigation, fits the cramped cell.
  const CalEvent = ({ c }) => {
    const hasNotes = sessionNotes(c).length > 0;
    const sel = calNoteClassId===c.id;
    return (
      <div onClick={(e)=>{ e.stopPropagation(); nav('class_detail',{classId:c.id}); }}
        title={`${c.name}${c.time?` · ${fmtTime(c.time)}`:''}${c.location?` · ${c.location}`:''}`}
        style={{background:sel?C.gold+'33':C.goldBg,border:`1px solid ${sel?C.gold:C.gold+'55'}`,borderRadius:4,padding:'2px 5px',marginBottom:3,cursor:'pointer',display:'flex',alignItems:'center',gap:4,overflow:'hidden'}}>
        {c.time && <span style={{color:C.gold,fontSize:9,fontWeight:600,flexShrink:0}}>{fmtTime(c.time)}</span>}
        <span style={{color:C.text,fontSize:10,whiteSpace:'nowrap',overflow:'hidden',textOverflow:'ellipsis'}}>{c.name}</span>
        {hasNotes && <span onClick={(e)=>{ e.stopPropagation(); toggleCalNote(c.id); }} title="Show note" style={{marginLeft:'auto',fontSize:9,flexShrink:0,cursor:'pointer',opacity:sel?1:0.85}}>🗒️</span>}
      </div>
    );
  };

  // Note panel shown beneath the calendar grid for the currently-selected class.
  const CalNotePanel = () => {
    if (!calNoteClassId) return null;
    const c = oc.find(x=>x.id===calNoteClassId);
    if (!c) return null;
    const sn = sessionNotes(c);
    if (!sn.length) return null;
    return (
      <div style={{marginTop:14,background:C.surf,border:`1px solid ${C.gold}55`,borderRadius:8,padding:'12px 16px'}}>
        <div style={{display:'flex',alignItems:'center',justifyContent:'space-between',marginBottom:8}}>
          <div style={{display:'flex',alignItems:'baseline',gap:8,minWidth:0}}>
            <span style={{color:C.text,fontSize:14,fontWeight:500,whiteSpace:'nowrap',overflow:'hidden',textOverflow:'ellipsis'}}>{c.name}</span>
            <span style={{color:C.muted,fontSize:11,flexShrink:0}}>{fmt(c.date)}</span>
          </div>
          <div style={{display:'flex',alignItems:'center',gap:12,flexShrink:0}}>
            <span style={{color:C.blue,fontSize:11,cursor:'pointer'}} onClick={()=>nav('class_detail',{classId:c.id})}>Open class →</span>
            <span style={{color:C.muted,fontSize:14,cursor:'pointer',lineHeight:1}} onClick={()=>setCalNoteClassId(null)} title="Close">×</span>
          </div>
        </div>
        {sn.map(n=>(
          <div key={n.id} style={{display:'flex',gap:8,padding:'5px 0',color:C.text,fontSize:13,lineHeight:1.6}}>
            <span style={{opacity:0.7,flexShrink:0}}>{n._reflection?'📔':(INTERACTION_KINDS[n.kind]||INTERACTION_KINDS.note).icon}</span>
            <span>{n.text}</span>
          </div>
        ))}
      </div>
    );
  };

  const DOW = ['Mon','Tue','Wed','Thu','Fri','Sat','Sun'];

  // WEEKLY calendar: 7 day-columns (Mon–Sun) anchored to calAnchor's week.
  const WeekCalendar = () => {
    const start = startOfWeek(calAnchor);
    const days = Array.from({length:7},(_,i)=>addDays(start,i));
    const label = `${new Date(days[0]+'T12:00').toLocaleDateString('en-GB',{day:'numeric',month:'short'})} – ${new Date(days[6]+'T12:00').toLocaleDateString('en-GB',{day:'numeric',month:'short',year:'numeric'})}`;
    const count = days.reduce((s,d)=>s+(classesByDate[d]?.length||0),0);
    return (
      <div>
        <CalNav label={label} count={count} onPrev={()=>setCalAnchor(addDays(calAnchor,-7))} onNext={()=>setCalAnchor(addDays(calAnchor,7))} onToday={()=>setCalAnchor(today())} />
        <div style={{display:'grid',gridTemplateColumns:'repeat(7,1fr)',gap:6}}>
          {days.map((d,i)=>{
            const isToday = d===today();
            const dayClasses = classesByDate[d]||[];
            return (
              <div key={d} style={{border:`1px solid ${isToday?C.gold+'88':C.border}`,borderRadius:6,minHeight:120,padding:6,background:isToday?C.goldBg:C.card}}>
                <div style={{display:'flex',justifyContent:'space-between',alignItems:'baseline',marginBottom:5}}>
                  <span style={{color:C.muted,fontSize:9,fontWeight:600,letterSpacing:'0.5px'}}>{DOW[i]}</span>
                  <span style={{color:isToday?C.gold:C.text,fontSize:14,fontWeight:isToday?600:400,fontFamily:"'Cormorant Garamond',serif"}}>{new Date(d+'T12:00').getDate()}</span>
                </div>
                {dayClasses.map(c=><CalEvent key={c.id} c={c} />)}
              </div>
            );
          })}
        </div>
        <CalNotePanel />
      </div>
    );
  };

  // MONTHLY calendar: classic 6-row × 7-col grid for calAnchor's month, with
  // leading/trailing days from adjacent months dimmed.
  const MonthCalendar = () => {
    const anchor = new Date(calAnchor+'T12:00');
    const year = anchor.getFullYear(), month = anchor.getMonth();
    const first = new Date(year, month, 1);
    const gridStart = startOfWeek(first.toISOString().slice(0,10));
    const cells = Array.from({length:42},(_,i)=>addDays(gridStart,i));
    const label = anchor.toLocaleDateString('en-GB',{month:'long',year:'numeric'});
    const count = oc.filter(c=>{ const d=new Date(c.date+'T12:00'); return d.getFullYear()===year && d.getMonth()===month; }).length;
    const prevMonth = ()=>{ const d=new Date(year,month-1,1); setCalAnchor(d.toISOString().slice(0,10)); };
    const nextMonth = ()=>{ const d=new Date(year,month+1,1); setCalAnchor(d.toISOString().slice(0,10)); };
    return (
      <div>
        <CalNav label={label} count={count} onPrev={prevMonth} onNext={nextMonth} onToday={()=>setCalAnchor(today())} />
        <div style={{display:'grid',gridTemplateColumns:'repeat(7,1fr)',gap:1,marginBottom:4}}>
          {DOW.map(d=><div key={d} style={{textAlign:'center',color:C.muted,fontSize:9,fontWeight:600,letterSpacing:'0.5px',padding:'2px 0'}}>{d}</div>)}
        </div>
        <div style={{display:'grid',gridTemplateColumns:'repeat(7,1fr)',gap:4}}>
          {cells.map(d=>{
            const dd = new Date(d+'T12:00');
            const inMonth = dd.getMonth()===month;
            const isToday = d===today();
            const dayClasses = classesByDate[d]||[];
            return (
              <div key={d} style={{border:`1px solid ${isToday?C.gold+'88':C.border}`,borderRadius:6,minHeight:84,padding:5,background:isToday?C.goldBg:(inMonth?C.card:'transparent'),opacity:inMonth?1:0.4}}>
                <div style={{color:isToday?C.gold:C.text,fontSize:12,fontWeight:isToday?600:400,marginBottom:3,textAlign:'right'}}>{dd.getDate()}</div>
                {dayClasses.slice(0,3).map(c=><CalEvent key={c.id} c={c} />)}
                {dayClasses.length>3 && <div style={{color:C.muted,fontSize:9,paddingLeft:2}}>+{dayClasses.length-3} more</div>}
              </div>
            );
          })}
        </div>
        <CalNotePanel />
      </div>
    );
  };

  // Shared calendar navigator (‹ label › + "Today" + count).
  const CalNav = ({ label, count, onPrev, onNext, onToday }) => (
    <div style={{display:'flex',alignItems:'center',gap:10,marginBottom:14,flexWrap:'wrap'}}>
      <button onClick={onPrev} style={{background:'none',border:`1px solid ${C.border}`,color:C.muted,cursor:'pointer',borderRadius:6,fontSize:14,padding:'4px 10px',lineHeight:1,fontFamily:"'Jost',sans-serif"}}>‹</button>
      <div style={{fontFamily:"'Cormorant Garamond',serif",fontSize:18,color:C.text,fontWeight:600,minWidth:150}}>{label}</div>
      <button onClick={onNext} style={{background:'none',border:`1px solid ${C.border}`,color:C.muted,cursor:'pointer',borderRadius:6,fontSize:14,padding:'4px 10px',lineHeight:1,fontFamily:"'Jost',sans-serif"}}>›</button>
      <button onClick={onToday} style={{background:C.goldBg,border:`1px solid ${C.gold}88`,color:C.gold,cursor:'pointer',borderRadius:6,fontSize:12,padding:'4px 11px',fontFamily:"'Jost',sans-serif",letterSpacing:'0.3px'}}>Today</button>
      <div style={{flex:1}} />
      <div style={{color:C.muted,fontSize:12}}>{count} class{count!==1?'es':''}</div>
    </div>
  );

  const tabList = [{id:'people',label:`People (${op.length})`},{id:'classes',label:`Classes (${oc.length})`},{id:'notes',label:`Notes (${orgNotes.length})`}];
  if(showInvoices) tabList.push({id:'invoices',label:`Invoices (${oi.length})`});
  // Mobile tab metadata (icon + short name + count), in the same order as tabList.
  const mobileTabs = [
    {id:'people',  icon:'👤', name:'People',  count:op.length},
    {id:'classes', icon:'📅', name:'Classes', count:oc.length},
    {id:'notes',   icon:'💬', name:'Notes',   count:orgNotes.length},
  ];
  if(showInvoices) mobileTabs.push({id:'invoices', icon:'🧾', name:'Invoices', count:oi.length});
  // Guard: a persisted tab may be invalid for this org (e.g. 'invoices' on an
  // org that doesn't bill). Fall back to People so the body never renders blank.
  useEffect(() => { if(!tabList.some(t=>t.id===tab)) setTab('people'); }, [tab, showInvoices]);
  // Org Info card collapse — persisted per-device. Collapsed → header (badge +
  // name) only; body hidden. Mirrors the contact card on PersonDetail.
  const [infoOpen, setInfoOpen] = useLocalStorage('felt.orgDetail.infoOpen', true);
  return (
    <div style={{padding: isMobile ? '12px 12px 24px' : '32px 36px'}}>
      <PageHead back={backInfo?.label} onBack={backInfo?.onBack} action={<Btn small={isMobile} variant="secondary" onClick={onEdit}>Edit</Btn>}>{org.name}</PageHead>
      <div style={{display:'grid',gridTemplateColumns: isMobile ? '1fr' : '260px 1fr',gap: isMobile ? 14 : 24}}>
        <div>
        <div style={{background:C.card,border:`1px solid ${C.border}`,borderRadius:8,alignSelf:'start',overflow:'hidden',marginBottom:14}}>
          <div onClick={()=>setInfoOpen(v=>!v)}
            style={{position: isMobile ? 'static' : 'sticky',top: isMobile?97:0,zIndex:4,background:C.card,display:'flex',alignItems:'center',gap:10,padding:'14px 20px',cursor:'pointer',borderBottom: infoOpen?`1px solid ${C.border}`:'none'}}>
            <div style={{flex:1,minWidth:0,display:'flex',flexDirection:'column',gap:6,alignItems:'flex-start'}}>
              <div style={{display:'flex',alignItems:'center',gap:6,flexWrap:'wrap'}}>
                <OrgBadge type={org.type} />
                {org.type==='care_home' && org.outreachStage && (() => {
                  const sm = CARE_HOME_STAGES[org.outreachStage];
                  if (!sm) return null;
                  return <span style={{background:sm.bg,color:sm.color,fontSize:10,fontWeight:600,padding:'2px 8px',borderRadius:20,letterSpacing:'0.7px',textTransform:'uppercase',whiteSpace:'nowrap'}}>{sm.label}</span>;
                })()}
              </div>
              {!infoOpen && <div style={{color:C.text,fontSize:14,fontWeight:500,whiteSpace:'nowrap',overflow:'hidden',textOverflow:'ellipsis'}}>{org.name}</div>}
            </div>
            <span aria-hidden="true" style={{color:C.muted,fontSize:12,flexShrink:0,transition:'transform 0.18s',transform:infoOpen?'rotate(0deg)':'rotate(-90deg)',display:'inline-block'}}>▾</span>
          </div>
          {infoOpen && <div style={{padding:'12px 20px 20px'}}>
          <div style={{display:'flex',flexDirection:'column',gap:12}}>
            {org.type==='care_home' && org.nextContactDate && (() => {
              const overdue = org.nextContactDate < today();
              const isToday = org.nextContactDate === today();
              const color = overdue ? C.red : isToday ? C.gold : C.text;
              const label = org.outreachStage === 'taster_booked' ? 'TASTER DATE' : 'NEXT CONTACT';
              return <div><div style={{color:C.muted,fontSize:10,marginBottom:2}}>{label}</div><div style={{color,fontSize:13,fontWeight:overdue||isToday?600:400}}>{fmt(org.nextContactDate)}{overdue?' (overdue)':isToday?' (today)':''}</div></div>;
            })()}
            {org.contactName&&<div><div style={{color:C.muted,fontSize:10,marginBottom:2}}>CONTACT</div><div style={{color:C.text,fontSize:14}}>{org.contactName}</div></div>}
            {org.address&&<div><div style={{color:C.muted,fontSize:10,marginBottom:2}}>ADDRESS</div><div style={{color:C.text,fontSize:13}}>{org.address}</div></div>}
            {org.phone&&<div><div style={{color:C.muted,fontSize:10,marginBottom:2}}>PHONE</div><div style={{color:C.text,fontSize:13}}>{org.phone}</div></div>}
            {org.email&&<div><div style={{color:C.muted,fontSize:10,marginBottom:2}}>EMAIL</div><div style={{color:C.gold,fontSize:13}}>{org.email}</div></div>}
            {org.website&&<div><div style={{color:C.muted,fontSize:10,marginBottom:2}}>WEBSITE</div><a href={/^https?:\/\//i.test(org.website)?org.website:`https://${org.website}`} target="_blank" rel="noopener noreferrer" style={{color:C.blue,fontSize:13,textDecoration:'none',wordBreak:'break-all'}}>{org.website}</a></div>}
          </div>
          {org.notes&&<div style={{borderTop:`1px solid ${C.border}`,marginTop:16,paddingTop:14,color:C.muted,fontSize:13,lineHeight:1.6}}>{org.notes}</div>}
          </div>}
        </div>
        <ContactDatesCard anchor={{orgId: org.id}} contactDates={contactDates}
          onAdd={onAddContactDate} onUpdate={onUpdateContactDate} onRemove={onRemoveContactDate} />
        <LinksCard anchor={{orgId: org.id}} links={links}
          onAdd={onAddLink} onUpdate={onUpdateLink} onDelete={onDeleteLink} onToggleStar={onToggleLinkStar} />
        </div>
        <div>
          {isMobile ? (
            <MobileTabBar topOffset={97} tabs={mobileTabs} active={tab} onChange={setTab} />
          ) : (
            <Tabs tabs={tabList} active={tab} onChange={setTab} />
          )}
          {tab==='people'&&<>
            <div style={{display:'flex',justifyContent:'space-between',alignItems:'center',gap:12,marginBottom:12,flexWrap:'wrap'}}>
              <input value={peopleQuery} onChange={e=>setPeopleQuery(e.target.value)} placeholder="Search by name..." style={{flex:'1 1 200px',maxWidth:280,background:C.card,border:`1px solid ${C.border}`,borderRadius:6,color:C.text,fontSize:13,padding:'8px 12px',fontFamily:"'Jost',sans-serif",boxSizing:'border-box'}} />
              <Btn small onClick={onAddPerson}>+ Add Person</Btn>
            </div>
            {op.length>0 && memberRoles.length>0 && (
              <div style={{display:'flex',gap:6,flexWrap:'wrap',marginBottom:14}}>
                {['all',...memberRoles].map(r=>{
                  const active=effectivePeopleRole===r;
                  const count = r==='all' ? op.length : op.filter(p=>(p.roles||[]).includes(r)).length;
                  const meta = r==='all' ? null : (personRoles[r]||PERSON_ROLES[r]);
                  return <button key={r} onClick={()=>setPeopleRole(r)} style={{background:active?(meta?meta.bg:C.surf):'transparent',color:active?(meta?meta.color:C.text):C.muted,border:`1px solid ${active?(meta?meta.color+'88':C.border):C.border}`,borderRadius:4,fontSize:11,fontWeight:500,letterSpacing:'0.3px',padding:'4px 10px',cursor:'pointer',fontFamily:"'Jost',sans-serif",display:'inline-flex',alignItems:'center',gap:5}}>
                    <span>{r==='all'?'All':roleLabel(r)}</span><span style={{opacity:0.55,fontSize:10}}>{count}</span>
                  </button>;
                })}
              </div>
            )}
            {op.length?(visiblePeople.length?<div style={{border:`1px solid ${C.border}`,borderRadius:8,overflow:'hidden'}}>
              {visiblePeople.map(p=>(
                <Row key={p.id} onClick={()=>nav('person_detail',{personId:p.id})}>
                  <Avatar name={p.name} size={34} role={primaryRole(p)} />
                  <div style={{flex:1}}><div style={{color:C.text,fontSize:14}}>{p.name}</div></div>
                  <div style={{display:'flex',gap:4,flexWrap:'wrap',justifyContent:'flex-end'}}>{p.roles.map(r=><RoleBadge key={r} role={r} />)}</div>
                </Row>
              ))}
            </div>:<Empty text="No people match" />):<Empty text="No people added yet" />}
          </>}
          {tab==='classes'&&<>
            <div style={{display:'flex',justifyContent:'space-between',alignItems:'center',marginBottom:12,gap:12,flexWrap:'wrap'}}>
              {/* List (flat) / Weekly + Monthly (calendar) toggle */}
              <div style={{display:'flex',gap:6}}>
                {[['list','List'],['week','Weekly'],['month','Monthly']].map(([v,l])=>{
                  const active=eventsView===v;
                  return <button key={v} onClick={()=>setEventsView(v)} style={{background:active?C.goldBg:'transparent',color:active?C.gold:C.muted,border:`1px solid ${active?C.gold+'88':C.border}`,borderRadius:4,fontSize:11,fontWeight:500,letterSpacing:'0.3px',padding:'4px 12px',cursor:'pointer',fontFamily:"'Jost',sans-serif"}}>{l}</button>;
                })}
                {/* When filter — only meaningful for the List view */}
                {eventsView==='list' && <span style={{width:1,background:C.border,margin:'2px 2px'}} />}
                {eventsView==='list' && [['all','All'],['upcoming','Upcoming'],['past','Past']].map(([v,l])=>{
                  const active=whenFilter===v;
                  return <button key={v} onClick={()=>setWhenFilter(v)} style={{background:active?C.goldBg:'transparent',color:active?C.gold:C.muted,border:`1px solid ${active?C.gold+'88':C.border}`,borderRadius:4,fontSize:11,fontWeight:500,letterSpacing:'0.3px',padding:'4px 12px',cursor:'pointer',fontFamily:"'Jost',sans-serif"}}>{l}</button>;
                })}
              </div>
              <Btn small onClick={onAddClass}>+ Add Class</Btn>
            </div>
            {oc.length ? (
              eventsView==='list' ? (
                listByMonth.length ? (
                <div style={{display:'flex',flexDirection:'column',gap:18}}>
                  {listByMonth.map(g=>(
                    <div key={g.key}>
                      <div style={{display:'flex',alignItems:'center',gap:10,marginBottom:8}}>
                        <span style={{color:C.gold,fontSize:12,fontWeight:600,letterSpacing:'0.5px'}}>{g.label}</span>
                        <span style={{flex:1,height:1,background:C.border}} />
                        <span style={{color:C.muted,fontSize:11}}>{g.items.length} {g.items.length===1?'class':'classes'}</span>
                      </div>
                      <div style={{border:`1px solid ${C.border}`,borderRadius:8,overflow:'hidden'}}>
                        {g.items.map(c=><SessionNoteRow key={c.id} c={c} notesList={sessionNotes(c)} open={expandedNotes.has(c.id)} onToggle={()=>toggleExpand(c.id)} nav={nav} />)}
                      </div>
                    </div>
                  ))}
                </div>
                ) : <Empty text={whenFilter==='upcoming'?'No upcoming classes':whenFilter==='past'?'No past classes':'No classes logged yet'} />
              ) : eventsView==='week' ? <WeekCalendar /> : <MonthCalendar />
            ):<Empty text="No classes logged yet" />}
          </>}
          {tab==='notes'&&<>
            {/* Role filter — slices member notes by Felt Body role (design #26) */}
            {orgNotes.length>0 && memberRoles.length>0 && (
              <div style={{display:'flex',gap:6,flexWrap:'wrap',marginBottom:14}}>
                {['all',...memberRoles].map(r=>{
                  const active=effectiveRole===r;
                  const count = r==='all' ? orgNotes.length : orgNotes.filter(n=>(n._person?.roles||[]).includes(r)).length;
                  const meta = r==='all' ? null : (personRoles[r]||PERSON_ROLES[r]);
                  return <button key={r} onClick={()=>setNoteRole(r)} style={{background:active?(meta?meta.bg:C.surf):'transparent',color:active?(meta?meta.color:C.text):C.muted,border:`1px solid ${active?(meta?meta.color+'88':C.border):C.border}`,borderRadius:4,fontSize:11,fontWeight:500,letterSpacing:'0.3px',padding:'4px 10px',cursor:'pointer',fontFamily:"'Jost',sans-serif",display:'inline-flex',alignItems:'center',gap:5}}>
                    <span>{r==='all'?'All':roleLabel(r)}</span><span style={{opacity:0.55,fontSize:10}}>{count}</span>
                  </button>;
                })}
              </div>
            )}
            {visibleNotes.length ? (
              <div>
                {visibleNotes.map(n=>(
                  <div key={n.id}>
                    {/* Whose note — clickable through to the contact */}
                    <div onClick={()=>nav('person_detail',{personId:n.personId})} style={{display:'flex',alignItems:'center',gap:8,margin:'2px 0 4px',cursor:'pointer'}}>
                      <Avatar name={n._person?.name||'?'} size={22} role={n._person?primaryRole(n._person):'other'} />
                      <span style={{color:C.muted,fontSize:11}}>{n._person?.name||'Unknown'} · {fmt(n.date)}</span>
                    </div>
                    <NoteCard note={n}
                      onToggleImportant={onToggleImportant}
                      onClearAction={onClearAction}
                      onReopenNote={onReopenNote}
                      onUpdateActionDate={onUpdateActionDate}
                      onDelete={onDeleteNote}
                      onAddToCalendar={onAddToCalendar}
                      onClick={()=>nav('person_detail',{personId:n.personId,highlightNoteId:n.id})} />
                  </div>
                ))}
              </div>
            ):<Empty text={orgNotes.length? 'No notes for this role' : 'No notes from members yet'} />}
          </>}
          {tab==='invoices'&&<>
            <div style={{display:'flex',justifyContent:'space-between',alignItems:'center',marginBottom:12,gap:12,flexWrap:'wrap'}}>
              {/* Status filter chips — 'all' + statuses present on this org */}
              <div style={{display:'flex',gap:6,flexWrap:'wrap'}}>
                {['all',...invStatuses].map(s=>{
                  const active=effectiveInvStatus===s;
                  const sm = s==='all' ? null : (INV_STATUS[s]||INV_STATUS.draft);
                  const count = s==='all' ? oi.length : oi.filter(i=>i.status===s).length;
                  return <button key={s} onClick={()=>setInvStatus(s)} style={{background:active?(sm?sm.bg:C.surf):'transparent',color:active?(sm?sm.color:C.text):C.muted,border:`1px solid ${active?(sm?sm.color+'88':C.border):C.border}`,borderRadius:4,fontSize:11,fontWeight:500,letterSpacing:'0.3px',padding:'4px 10px',cursor:'pointer',fontFamily:"'Jost',sans-serif",display:'inline-flex',alignItems:'center',gap:5}}>
                    <span>{s==='all'?'All':sm.label}</span><span style={{opacity:0.55,fontSize:10}}>{count}</span>
                  </button>;
                })}
              </div>
              <Btn small onClick={onCreateInvoice}>+ Create Invoice</Btn>
            </div>
            {visibleInvoices.length?<>
              <div style={{border:`1px solid ${C.border}`,borderRadius:8,overflow:'hidden'}}>
              {visibleInvoices.map(inv=>{
                const sm=INV_STATUS[inv.status]||INV_STATUS.draft;
                return (
                  <Row key={inv.id} onClick={()=>nav('invoice_detail',{invoiceId:inv.id})}>
                    <div style={{flex:1}}>
                      <div style={{color:C.text,fontSize:14,fontWeight:500}}>{inv.invoiceNumber}</div>
                      <div style={{color:C.muted,fontSize:12}}>Issued {fmt(inv.issueDate)} · Due {fmt(inv.dueDate)}</div>
                    </div>
                    <div style={{color:C.gold,fontSize:14,fontWeight:500}}>{fmtMoney(inv.total)}</div>
                    <span style={{background:sm.bg,color:sm.color,fontSize:10,fontWeight:600,padding:'2px 8px',borderRadius:20,letterSpacing:'0.7px',textTransform:'uppercase'}}>{sm.label}</span>
                  </Row>
                );
              })}
              </div>
              {/* Totals reflect the current filter. Outstanding = anything not paid. */}
              <div style={{display:'flex',justifyContent:'flex-end',gap:24,marginTop:12,padding:'0 4px'}}>
                {(() => {
                  const sum = visibleInvoices.reduce((s,i)=>s+(i.total||0),0);
                  const outstanding = visibleInvoices.filter(i=>i.status!=='paid').reduce((s,i)=>s+(i.total||0),0);
                  return (<>
                    {outstanding>0 && outstanding!==sum && <div style={{color:C.muted,fontSize:13}}>Outstanding <span style={{color:C.text,fontWeight:500,marginLeft:6}}>{fmtMoney(outstanding)}</span></div>}
                    <div style={{color:C.muted,fontSize:13}}>{effectiveInvStatus==='all'?'Total':INV_STATUS[effectiveInvStatus]?.label} <span style={{color:C.gold,fontWeight:600,marginLeft:6,fontSize:15}}>{fmtMoney(sum)}</span></div>
                  </>);
                })()}
              </div>
            </>:<Empty text={oi.length? 'No invoices with this status' : 'No invoices yet'} />}
          </>}
        </div>
      </div>
    </div>
  );
}

// ─── PEOPLE LIST / DETAIL ────────────────────────────────────────────────────

export function HouseholdModal({ person, household, roster, allPeople, households, householdMembers, orgs, onClose, onCreateHousehold, onRenameHousehold, onSetHouseholdParent, onDeleteHousehold, onAddHouseholdMember, onCreatePersonForHousehold, onUpdateMemberRelationship, onRemoveHouseholdMember, nav }) {
  const isMobile = useIsMobile();
  const [name, setName] = useState(household?.name || `${person.name.split(' ').slice(-1)[0]} Household`);
  const [founderRel, setFounderRel] = useState('adult');
  const [busy, setBusy] = useState(false);
  // Add-member sub-form state (only used when a household exists)
  const [addPersonId, setAddPersonId] = useState('');
  const [addRel, setAddRel] = useState('child');
  const [addBusy, setAddBusy] = useState(false);
  const [addQuery, setAddQuery] = useState(''); // search filter for the existing-contact picker
  const [confirmDelete, setConfirmDelete] = useState(false);
  // "+ Add new contact" sub-mode: when set, we show AddPersonForm and, on save,
  // create the person + add them to this household with `newContactRel`. The
  // chosen relationship is captured before opening the form so the new contact
  // lands with the right label.
  const [addingNew, setAddingNew] = useState(false);
  const [newContactRel, setNewContactRel] = useState('child');
  // Join-existing sub-mode (reached via a subtle link on the create screen):
  // pick an existing household this person isn't already in, choose a
  // relationship, and link them via onAddHouseholdMember.
  const [joinMode, setJoinMode] = useState(false);
  const [joinHouseholdId, setJoinHouseholdId] = useState('');
  const [joinRel, setJoinRel] = useState('adult');
  const [joinBusy, setJoinBusy] = useState(false);
  // Households the person is NOT already a member of (the only ones worth joining).
  const personHouseholdIds = new Set(
    (householdMembers || []).filter(m => m.personId === person.id).map(m => m.householdId)
  );
  const joinableHouseholds = (households || [])
    .filter(h => !personHouseholdIds.has(h.id))
    .sort((a,b) => a.name.localeCompare(b.name));

  // People eligible to be added to THIS household: not deleted, and not already
  // a member of this specific household. A person CAN belong to multiple
  // households, so we no longer exclude people who are in some other household —
  // only those already on this household's roster.
  const inThisHousehold = new Set(
    (householdMembers || [])
      .filter(m => household && m.householdId === household.id)
      .map(m => m.personId)
  );
  const addable = (allPeople || [])
    .filter(p => !inThisHousehold.has(p.id))
    .sort((a,b) => a.name.localeCompare(b.name));
  // Search-filtered subset of `addable` for the existing-contact picker. Matches
  // name or email. If the currently-selected person drops out of the filter,
  // the select simply shows them not-listed; we keep addPersonId so a stray
  // keystroke doesn't silently clear a deliberate selection.
  const addableFiltered = (() => {
    const needle = addQuery.trim().toLowerCase();
    if (!needle) return addable;
    return addable.filter(p =>
      p.name.toLowerCase().includes(needle) || (p.email||'').toLowerCase().includes(needle));
  })();

  const relOpts = RELATIONSHIP_KEYS.map(k => ({ v:k, l:RELATIONSHIP_LABELS[k] }));

  // Greater-household ("parent") picker options. A household may belong to at
  // most one parent. To keep the tree acyclic we exclude, from the candidate
  // list, THIS household plus every household that (transitively) descends from
  // it — otherwise the user could pick a child as the parent and create a loop
  // (the DB trigger would reject it, but filtering here is friendlier). Walks
  // children downward from the current household, collecting ids to exclude.
  const excludedParentIds = (() => {
    if (!household) return new Set();
    const excl = new Set([household.id]);
    const kids = (parentId) => (households || []).filter(h => h.parentId === parentId);
    const stack = [household.id];
    let guard = 0;
    while (stack.length && guard < 1000) {
      guard++;
      const cur = stack.pop();
      for (const c of kids(cur)) {
        if (!excl.has(c.id)) { excl.add(c.id); stack.push(c.id); }
      }
    }
    return excl;
  })();
  const parentOptions = (households || [])
    .filter(h => !excludedParentIds.has(h.id))
    .sort((a,b) => a.name.localeCompare(b.name));

  const doCreate = async () => {
    const trimmed = name.trim();
    if (!trimmed || busy) return;
    setBusy(true);
    try { await onCreateHousehold(trimmed, person.id, founderRel); onClose(); }
    catch { setBusy(false); }
  };
  const doJoin = async () => {
    if (!joinHouseholdId || joinBusy) return;
    setJoinBusy(true);
    try { await onAddHouseholdMember(joinHouseholdId, person.id, joinRel); onClose(); }
    catch { setJoinBusy(false); }
  };
  const doRename = async () => {
    const trimmed = name.trim();
    if (!trimmed || trimmed === household.name) return;
    await onRenameHousehold(household.id, trimmed);
  };
  const doAddMember = async () => {
    if (!addPersonId || addBusy) return;
    setAddBusy(true);
    try {
      await onAddHouseholdMember(household.id, addPersonId, addRel);
      setAddPersonId(''); setAddRel('child');
    } catch { /* surfaced via onError */ }
    setAddBusy(false);
  };

  // ── Create mode (no household yet) ──────────────────────────────────────────
  if (!household) {
    // Join-existing sub-screen, reached via the subtle link below the create form.
    if (joinMode) {
      return (
        <Modal title="Join a household" onClose={onClose}>
          <div style={{color:C.muted,fontSize:12,marginBottom:18,lineHeight:1.5}}>
            Add <strong style={{color:C.text}}>{person.name}</strong> to an existing household. They'll keep any other households they belong to.
          </div>
          {joinableHouseholds.length ? (
            <>
              <FI label="HOUSEHOLD" value={joinHouseholdId} onChange={setJoinHouseholdId}
                opts={[{v:'',l:'Select a household…'}, ...joinableHouseholds.map(h=>({v:h.id,l:h.name}))]} />
              <FI label={`${person.name.toUpperCase()}'S RELATIONSHIP`} value={joinRel} onChange={setJoinRel} opts={relOpts} />
              <div style={{display:'flex',justifyContent:'space-between',alignItems:'center',gap:10,marginTop:8}}>
                <span style={{color:C.blue,fontSize:12,cursor:'pointer'}} onClick={()=>setJoinMode(false)}>← Create new instead</span>
                <div style={{display:'flex',gap:10}}>
                  <Btn variant="secondary" onClick={onClose}>Cancel</Btn>
                  <Btn onClick={doJoin} disabled={joinBusy || !joinHouseholdId}>{joinBusy?'Joining…':'Join household'}</Btn>
                </div>
              </div>
            </>
          ) : (
            <>
              <div style={{color:C.muted,fontSize:13,marginBottom:16}}>There are no other households to join yet.</div>
              <div style={{display:'flex',justifyContent:'flex-end',gap:10}}>
                <Btn variant="secondary" onClick={()=>setJoinMode(false)}>← Back</Btn>
              </div>
            </>
          )}
        </Modal>
      );
    }
    return (
      <Modal title="Create household" onClose={onClose}>
        <div style={{color:C.muted,fontSize:12,marginBottom:18,lineHeight:1.5}}>
          A household groups related contacts so you can see them together. <strong style={{color:C.text}}>{person.name}</strong> will be the first member — you can add others afterwards.
        </div>
        <FI label="HOUSEHOLD NAME" value={name} onChange={setName} />
        <FI label={`${person.name.toUpperCase()}'S RELATIONSHIP`} value={founderRel} onChange={setFounderRel} opts={relOpts} />
        <div style={{display:'flex',justifyContent:'space-between',alignItems:'center',gap:10,marginTop:8}}>
          {joinableHouseholds.length > 0
            ? <span style={{color:C.blue,fontSize:12,cursor:'pointer'}} onClick={()=>setJoinMode(true)}>or add to an existing household</span>
            : <span />}
          <div style={{display:'flex',gap:10}}>
            <Btn variant="secondary" onClick={onClose}>Cancel</Btn>
            <Btn onClick={doCreate} disabled={busy || !name.trim()}>{busy?'Creating…':'Create household'}</Btn>
          </div>
        </div>
      </Modal>
    );
  }

  // ── Add-new-contact sub-mode (only reachable from manage mode) ───────────────
  // Renders AddPersonForm. On save, the parent creates the person AND links them
  // to this household with the relationship picked before opening the form.
  if (addingNew && household) {
    return (
      <AddPersonForm
        orgs={orgs}
        defaultName={addQuery.trim()}
        onSave={async (p) => { await onCreatePersonForHousehold(household.id, p, newContactRel); }}
        onClose={() => setAddingNew(false)}
      />
    );
  }

  // ── Manage mode (household exists) ──────────────────────────────────────────
  return (
    <Modal title={`Household: ${household.name}`} onClose={onClose} wide>
      {/* Rename */}
      <div style={{marginBottom:18}}>
        <label style={{display:'block',color:C.muted,fontSize:10,letterSpacing:'0.5px',marginBottom:5}}>HOUSEHOLD NAME</label>
        <div style={{display:'flex',gap:8}}>
          <input value={name} onChange={e=>setName(e.target.value)} onBlur={doRename}
            style={{flex:1,background:C.card,border:`1px solid ${C.border}`,borderRadius:6,color:C.text,fontSize:13,padding:'8px 10px',fontFamily:"'Jost',sans-serif"}} />
        </div>
        <div style={{color:C.muted,fontSize:10,marginTop:4,fontStyle:'italic'}}>Saves when you click away.</div>
      </div>

      {/* Greater household (parent) — optional. Groups this household under a
          larger one (e.g. an extended family) without moving any members. */}
      {onSetHouseholdParent && (
        <div style={{marginBottom:18}}>
          <label style={{display:'block',color:C.muted,fontSize:10,letterSpacing:'0.5px',marginBottom:5}}>GREATER HOUSEHOLD (OPTIONAL)</label>
          <select value={household.parentId || ''} onChange={e=>onSetHouseholdParent(household.id, e.target.value || null)}
            style={{width:'100%',background:C.card,border:`1px solid ${C.border}`,borderRadius:6,color:C.text,fontSize:isMobile?16:13,padding:'8px 10px',fontFamily:"'Jost',sans-serif",boxSizing:'border-box'}}>
            <option value="">— none (top-level household) —</option>
            {parentOptions.map(h=><option key={h.id} value={h.id}>{h.name}</option>)}
          </select>
          <div style={{color:C.muted,fontSize:10,marginTop:4,fontStyle:'italic'}}>
            Links this household under a larger one for grouping. Members stay where they are.
          </div>
        </div>
      )}

      {/* Members */}
      <div style={{marginBottom:18}}>
        <div style={{color:C.muted,fontSize:10,letterSpacing:'0.5px',marginBottom:8}}>MEMBERS ({roster.length})</div>
        <div style={{display:'flex',flexDirection:'column',gap:6}}>
          {roster.map(({membership, person:mp}) => {
            const isSelf = mp.id === person.id;
            return (
              <div key={membership.id} style={{display:'flex',alignItems:'center',gap:8,padding:'8px 10px',background:C.card,border:`1px solid ${C.border}`,borderRadius:6}}>
                <div style={{flex:1,minWidth:0}}>
                  <div onClick={isSelf?undefined:()=>{onClose();nav('person_detail',{personId:mp.id});}}
                    style={{color:isSelf?C.text:C.blue,fontSize:13,fontWeight:500,cursor:isSelf?'default':'pointer',whiteSpace:'nowrap',overflow:'hidden',textOverflow:'ellipsis'}}>
                    {mp.name}{isSelf && <span style={{color:C.muted,fontSize:11,fontStyle:'italic'}}> · this contact</span>}
                  </div>
                </div>
                <select value={membership.relationship} onChange={e=>onUpdateMemberRelationship(membership.id, e.target.value)}
                  style={{background:C.surf,border:`1px solid ${C.border}`,borderRadius:5,color:C.text,fontSize:12,padding:'5px 7px',fontFamily:"'Jost',sans-serif"}}>
                  {relOpts.map(o=><option key={o.v} value={o.v}>{o.l}</option>)}
                </select>
                <ConfirmBtn idleLabel="Remove" onConfirm={()=>onRemoveHouseholdMember(membership.id)} title="Remove from household" />
              </div>
            );
          })}
        </div>
      </div>

      {/* Add member */}
      <div style={{marginBottom:18,borderTop:`1px solid ${C.border}`,paddingTop:16}}>
        <div style={{color:C.muted,fontSize:10,letterSpacing:'0.5px',marginBottom:8}}>ADD A MEMBER</div>
        {addable.length > 0 && (
          <div style={{display:'flex',flexDirection:isMobile?'column':'row',gap:isMobile?10:8,alignItems:isMobile?'stretch':'flex-end',flexWrap:'wrap',marginBottom:10}}>
            <div style={{flex:isMobile?'1 1 auto':'2 1 200px',minWidth:0}}>
              <label style={{display:'block',color:C.muted,fontSize:10,letterSpacing:'0.5px',marginBottom:5}}>EXISTING CONTACT</label>
              <input value={addQuery} onChange={e=>setAddQuery(e.target.value)} placeholder="Search by name or email…"
                style={{width:'100%',background:C.surf,border:`1px solid ${C.border}`,borderRadius:6,color:C.text,fontSize:isMobile?16:13,padding:'8px 10px',fontFamily:"'Jost',sans-serif",marginBottom:6,boxSizing:'border-box'}} />
              <select value={addPersonId} onChange={e=>setAddPersonId(e.target.value)} size={addQuery.trim() ? Math.min(6, addableFiltered.length + 1) : 1}
                style={{width:'100%',background:C.card,border:`1px solid ${C.border}`,borderRadius:6,color:C.text,fontSize:isMobile?16:13,padding:'8px 10px',fontFamily:"'Jost',sans-serif",boxSizing:'border-box'}}>
                <option value="">— select contact —</option>
                {addableFiltered.map(p=><option key={p.id} value={p.id}>{p.name}{p.email?` · ${p.email}`:''}</option>)}
              </select>
              {addQuery.trim() && addableFiltered.length===0 && (
                <div style={{color:C.muted,fontSize:11,marginTop:4,fontStyle:'italic'}}>No contacts match “{addQuery.trim()}” — “+ Add new contact” below starts a new one with that name.</div>
              )}
            </div>
            <div style={{flex:isMobile?'1 1 auto':'1 1 120px'}}>
              <label style={{display:'block',color:C.muted,fontSize:10,letterSpacing:'0.5px',marginBottom:5}}>RELATIONSHIP</label>
              <select value={addRel} onChange={e=>setAddRel(e.target.value)}
                style={{width:'100%',background:C.card,border:`1px solid ${C.border}`,borderRadius:6,color:C.text,fontSize:isMobile?16:13,padding:'8px 10px',fontFamily:"'Jost',sans-serif",boxSizing:'border-box'}}>
                {relOpts.map(o=><option key={o.v} value={o.v}>{o.l}</option>)}
              </select>
            </div>
            <div style={isMobile?{width:'100%',display:'flex'}:undefined}>
              <Btn onClick={doAddMember} disabled={!addPersonId || addBusy}>{addBusy?'Adding…':'Add'}</Btn>
            </div>
          </div>
        )}
        {/* Add a brand-new contact straight into this household. Always
            available — even when every existing contact is already housed.
            The relationship picked here is applied when the new person saves. */}
        <div style={{display:'flex',gap:8,alignItems:'flex-end',flexWrap:'wrap'}}>
          <div style={{flex:'1 1 120px'}}>
            <label style={{display:'block',color:C.muted,fontSize:10,letterSpacing:'0.5px',marginBottom:5}}>NEW CONTACT'S RELATIONSHIP</label>
            <select value={newContactRel} onChange={e=>setNewContactRel(e.target.value)}
              style={{width:'100%',background:C.card,border:`1px solid ${C.border}`,borderRadius:6,color:C.text,fontSize:13,padding:'8px 10px',fontFamily:"'Jost',sans-serif"}}>
              {relOpts.map(o=><option key={o.v} value={o.v}>{o.l}</option>)}
            </select>
          </div>
          <Btn variant="ghost" onClick={()=>setAddingNew(true)}>+ Add new contact</Btn>
        </div>
      </div>

      {/* Delete household */}
      <div style={{borderTop:`1px solid ${C.border}`,paddingTop:16,display:'flex',justifyContent:'space-between',alignItems:'center'}}>
        <ConfirmBtn idleLabel="Delete household"
          armedLabel="Delete entire household?"
          onConfirm={()=>{ onDeleteHousehold(household.id); onClose(); }}
          title="Removes the household and unlinks all members. The contacts themselves are not deleted." />
        <Btn variant="secondary" onClick={onClose}>Done</Btn>
      </div>
    </Modal>
  );
}

// ─── CONTACT DATES CARD ───────────────────────────────────────────────────────
// Editable list of extra dated events (anniversaries etc.) for a person OR an
// org. Pass exactly one of personId / orgId. Recurring dates surface on the
// personal-mode Dashboard's upcoming panel; one-off dates are just stored here.
// Fields per row: date, label (free text), recurring toggle, optional note.
// Handlers come from the parent (server-confirmed create, optimistic update/
// delete). Rows sort by upcoming occurrence (recurring) then raw date.

// Hoisted to module scope so it keeps a stable component identity across
// parent re-renders. Defining it inside ContactDatesCard gave it a new
// identity on every keystroke (setD → re-render → new fn → remount), which
// blew away focus mid-type — the documented nested-component remount bug.
// ─── COLLAPSED EMAIL ROW (Comms tab, BUILD-22) ───────────────────────────────
// One-line title for an email card while "Email titles only" is on: direction ·
// subject (or a snippet) · attachment count · date. Clicking opens the full
// NoteCard in place. Carries data-note-id so the highlightNoteId scroll-to still
// finds it. Module scope on purpose — an inline component would remount on every
// PersonDetail render.
function CollapsedEmailRow({ note, onOpen, onToggleImportant, highlight }) {
  const inbound = note.direction === 'inbound';
  const dirColor = inbound ? C.blue : C.gold;
  const title = note.subject || plainText(note.text).slice(0, 100) || '(no subject)';
  const attachCount = Array.isArray(note.rawHeaders?.attachment_file_ids) ? note.rawHeaders.attachment_file_ids.length : 0;
  const pendingAction = note.actionDate && !note.completed;
  return (
    <div data-note-id={note.id} onClick={onOpen} title="Show this email"
      style={{
        display:'flex', alignItems:'center', gap:10, minWidth:0,
        background: note.important ? C.goldBg : C.card,
        borderLeft: `3px solid ${note.important ? C.gold : C.border}`,
        borderRadius:'0 6px 6px 0', padding:'7px 14px', marginBottom:6, cursor:'pointer',
        boxShadow: highlight ? `0 0 0 2px ${C.gold}` : 'none',
        transition:'box-shadow 0.4s ease, background 0.15s', scrollMarginTop:90,
      }}
      onMouseEnter={e=>{ e.currentTarget.style.background = C.surf; }}
      onMouseLeave={e=>{ e.currentTarget.style.background = note.important ? C.goldBg : C.card; }}>
      <span style={{color:C.muted,fontSize:10,flexShrink:0,transform:'rotate(-90deg)',display:'inline-block'}}>▾</span>
      <span style={{color:dirColor,fontSize:9,fontWeight:700,letterSpacing:'0.6px',textTransform:'uppercase',flexShrink:0}}>
        {inbound ? '↓ Received' : '↑ Sent'}
      </span>
      <span style={{color:C.text,fontSize:13,flex:1,minWidth:0,whiteSpace:'nowrap',overflow:'hidden',textOverflow:'ellipsis'}}>
        {title}
      </span>
      {/* Flag toggle right on the title row, so an email can be marked important
          without opening it first (same `important` column notes use). Stops
          propagation so the click doesn't also unfold the email. Falls back to
          a static marker when no handler is wired. */}
      {onToggleImportant ? (
        <button onClick={e=>{ e.stopPropagation(); onToggleImportant(note.id); }}
          title={note.important ? 'Unflag (no longer important)' : 'Flag as important'}
          style={{background:'none',border:'none',cursor:'pointer',padding:'0 2px',flexShrink:0,lineHeight:1,
            fontSize:13,color: note.important ? C.gold : C.muted, opacity: note.important ? 1 : 0.55,fontFamily:"'Jost',sans-serif"}}
          onMouseEnter={e=>{ e.currentTarget.style.opacity = 1; e.currentTarget.style.color = C.gold; }}
          onMouseLeave={e=>{ e.currentTarget.style.opacity = note.important ? 1 : 0.55; e.currentTarget.style.color = note.important ? C.gold : C.muted; }}>
          {note.important ? '⚑' : '⚐'}
        </button>
      ) : (note.important && <span title="Important" style={{color:C.gold,fontSize:11,flexShrink:0}}>⚑</span>)}
      {pendingAction && <span title={`Action by ${fmt(note.actionDate)}`} style={{fontSize:11,flexShrink:0}}>🗓</span>}
      {attachCount > 0 && <span title={`${attachCount} attachment${attachCount!==1?'s':''}`} style={{color:C.muted,fontSize:11,flexShrink:0}}>📎{attachCount>1?attachCount:''}</span>}
      <span style={{color:C.muted,fontSize:11,flexShrink:0}}>{fmt(note.date)}</span>
    </div>
  );
}

function DateForm({ d, setD, onSave, onCancel, saveLabel }) {
  const canSave = d.label.trim() && d.date;
  return (
    <div style={{background:C.card,border:`1px solid ${C.border}`,borderRadius:8,padding:'12px 14px',marginBottom:8}}>
      <div style={{display:'flex',gap:8,flexWrap:'wrap',marginBottom:8}}>
        <input type="date" value={d.date} onChange={e=>setD({...d,date:e.target.value})}
          style={{background:C.surf,border:`1px solid ${C.border}`,borderRadius:6,padding:'7px 10px',color:C.text,fontSize:13,fontFamily:"'Jost',sans-serif"}} />
        <input value={d.label} onChange={e=>setD({...d,label:e.target.value})} placeholder="Label (e.g. Wedding, Met)"
          style={{flex:1,minWidth:140,background:C.surf,border:`1px solid ${C.border}`,borderRadius:6,padding:'7px 10px',color:C.text,fontSize:13,fontFamily:"'Jost',sans-serif"}} />
      </div>
      <input value={d.note} onChange={e=>setD({...d,note:e.target.value})} placeholder="Note (optional)"
        style={{width:'100%',background:C.surf,border:`1px solid ${C.border}`,borderRadius:6,padding:'7px 10px',color:C.text,fontSize:13,fontFamily:"'Jost',sans-serif",marginBottom:8}} />
      <div style={{display:'flex',alignItems:'center',gap:12,flexWrap:'wrap'}}>
        <label style={{display:'flex',alignItems:'center',gap:6,color:C.muted,fontSize:12,cursor:'pointer'}}>
          <input type="checkbox" checked={d.recurring} onChange={e=>setD({...d,recurring:e.target.checked})} style={{accentColor:C.gold}} />
          Repeats every year
        </label>
        <div style={{marginLeft:'auto',display:'flex',gap:6}}>
          <Btn variant="secondary" small onClick={onCancel}>Cancel</Btn>
          <Btn small onClick={onSave} disabled={!canSave}>{saveLabel}</Btn>
        </div>
      </div>
    </div>
  );
}

// ─── LINKS CARD ──────────────────────────────────────────────────────────────
// Saved reference URLs for a person OR an org (the `links` table). Sits in the
// left column of PersonDetail / OrgDetail beside ContactDatesCard, same anchor
// pattern ({personId} XOR {orgId}). Links are added automatically from an email
// thread (Threads "Save links") or manually here. Fields: url, title, note,
// starred. Starred links float to the top. A link remembers the thread it came
// from (sourceThreadId) but we don't render a jump-back yet — that's a later
// pass once the value's proven.
//
// LinkForm is hoisted to module scope (never nested in LinksCard's render) so
// its inputs keep focus/state across parent re-renders — the same lesson as
// DateForm below.

const blankLink = { url: '', title: '', note: '', starred: false };

// Light URL sanity: accept anything that looks like it has a dot, prepend
// https:// if the user omitted the scheme. Not validation — just a nudge so a
// pasted "acme.co/x" becomes a working link. Returns '' for empty input.
const normaliseUrl = (raw) => {
  const s = String(raw || '').trim();
  if (!s) return '';
  if (/^https?:\/\//i.test(s)) return s;
  return `https://${s}`;
};

// ─── ROW ACTIONS (subtle hover menu) ─────────────────────────────────────────
// A quiet "⋯" affordance for row-level edit/remove, so cards like Links and
// Dates & anniversaries don't carry heavy Edit/Remove buttons on every row.
// Resting state is a single low-opacity dot cluster; hovering the row (or
// focusing the button) reveals it, and clicking opens a tiny popover with the
// real actions. Remove uses a two-tap arm (like ConfirmBtn) so a mis-click
// doesn't delete. Hoisted to module scope so its open/armed state survives
// parent re-renders. `hovered` is driven by the parent row via the render prop
// pattern below — we keep it self-contained instead to avoid prop-drilling
// re-renders. The trigger sits quietly at muted colour and opens a small
// popover with the real actions on click.
function RowActions({ onEdit, onRemove, removeTitle }) {
  const [open, setOpen] = useState(false);
  const [armed, setArmed] = useState(false);
  const ref = useRef(null);
  useEffect(() => {
    if (!open) { setArmed(false); return; }
    const onDoc = (e) => { if (ref.current && !ref.current.contains(e.target)) setOpen(false); };
    const onEsc = (e) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', onDoc);
    document.addEventListener('keydown', onEsc);
    return () => { document.removeEventListener('mousedown', onDoc); document.removeEventListener('keydown', onEsc); };
  }, [open]);
  return (
    <div ref={ref} style={{ position: 'relative', flexShrink: 0 }}>
      <button onClick={() => setOpen(v => !v)} title="Actions" aria-label="Row actions"
        style={{ background: 'none', border: 'none', color: C.muted, cursor: 'pointer',
          fontSize: 16, lineHeight: 1, padding: '2px 6px', borderRadius: 4, fontFamily: "'Jost',sans-serif" }}>
        ⋯
      </button>
      {open && (
        <div style={{ position: 'absolute', top: '100%', right: 0, marginTop: 4, zIndex: 20,
          background: C.surf, border: `1px solid ${C.border}`, borderRadius: 8, padding: 4,
          minWidth: 130, boxShadow: '0 6px 20px rgba(0,0,0,0.4)' }}>
          <button onClick={() => { setOpen(false); onEdit(); }}
            style={{ display: 'block', width: '100%', textAlign: 'left', background: 'none', border: 'none',
              color: C.text, cursor: 'pointer', fontSize: 13, padding: '7px 10px', borderRadius: 5, fontFamily: "'Jost',sans-serif" }}
            onMouseEnter={e => e.currentTarget.style.background = C.active}
            onMouseLeave={e => e.currentTarget.style.background = 'none'}>
            Edit
          </button>
          {!armed ? (
            <button onClick={() => setArmed(true)} title={removeTitle}
              style={{ display: 'block', width: '100%', textAlign: 'left', background: 'none', border: 'none',
                color: C.red, cursor: 'pointer', fontSize: 13, padding: '7px 10px', borderRadius: 5, fontFamily: "'Jost',sans-serif" }}
              onMouseEnter={e => e.currentTarget.style.background = C.active}
              onMouseLeave={e => e.currentTarget.style.background = 'none'}>
              Remove
            </button>
          ) : (
            <button onClick={() => { setOpen(false); onRemove(); }}
              style={{ display: 'block', width: '100%', textAlign: 'left', background: '#2a1313', border: `1px solid ${C.red}44`,
                color: C.red, cursor: 'pointer', fontSize: 13, padding: '7px 10px', borderRadius: 5, fontFamily: "'Jost',sans-serif" }}>
              Really remove?
            </button>
          )}
        </div>
      )}
    </div>
  );
}

function LinkForm({ d, setD, onSave, onCancel, saveLabel }) {
  const canSave = String(d.url || '').trim().length > 2;
  return (
    <div style={{background:C.card,border:`1px solid ${C.border}`,borderRadius:8,padding:'12px 14px',marginBottom:12}}>
      <FI label="URL" value={d.url} onChange={v=>setD({...d, url:v})} placeholder="https://…" />
      <FI label="Title (optional)" value={d.title} onChange={v=>setD({...d, title:v})} placeholder="What is this?" />
      <FI label="Note (optional)" value={d.note} onChange={v=>setD({...d, note:v})} rows={2} placeholder="Why it matters, context…" />
      <label style={{display:'flex',alignItems:'center',gap:8,margin:'2px 0 12px',cursor:'pointer',color:C.text,fontSize:13}}>
        <input type="checkbox" checked={!!d.starred} onChange={e=>setD({...d, starred:e.target.checked})}
          style={{cursor:'pointer',accentColor:C.gold,width:15,height:15}} />
        Star this link
      </label>
      <div style={{display:'flex',gap:8,justifyContent:'flex-end'}}>
        <Btn small variant="ghost" onClick={onCancel}>Cancel</Btn>
        <Btn small onClick={onSave} disabled={!canSave}>{saveLabel}</Btn>
      </div>
    </div>
  );
}

export function LinksCard({ anchor, links, onAdd, onUpdate, onDelete, onToggleStar }) {
  const mine = useMemo(() => {
    const list = (links || []).filter(l =>
      anchor.personId ? l.personId === anchor.personId : l.orgId === anchor.orgId);
    // Starred first, then newest. createdAt is an ISO string so string compare
    // is chronological; guard missing values so an old row can't wreck the sort.
    return list.slice().sort((a, b) => {
      if (!!b.starred !== !!a.starred) return (b.starred ? 1 : 0) - (a.starred ? 1 : 0);
      return String(b.createdAt || '').localeCompare(String(a.createdAt || ''));
    });
  }, [links, anchor]);

  const [adding, setAdding] = useState(false);
  const [draft, setDraft] = useState(blankLink);
  const [editId, setEditId] = useState(null);
  const [editDraft, setEditDraft] = useState(blankLink);
  const [busy, setBusy] = useState(false);

  const saveNew = async () => {
    const url = normaliseUrl(draft.url);
    if (!url || busy) return;
    setBusy(true);
    try {
      await onAdd({ ...anchor, url, title: draft.title.trim(), note: draft.note.trim(), starred: !!draft.starred });
      setDraft(blankLink); setAdding(false);
    } finally { setBusy(false); }
  };
  const startEdit = (l) => { setEditId(l.id); setEditDraft({ url: l.url, title: l.title || '', note: l.note || '', starred: !!l.starred }); };
  const saveEdit = () => {
    const url = normaliseUrl(editDraft.url);
    if (!url) return;
    onUpdate(editId, { ...anchor, url, title: editDraft.title.trim(), note: editDraft.note.trim(), starred: !!editDraft.starred });
    setEditId(null);
  };

  // A readable label for the link row: title if set, else a tidied host+path.
  const linkLabel = (l) => {
    if (l.title) return l.title;
    try {
      const u = new URL(l.url);
      return u.hostname.replace(/^www\./, '') + (u.pathname !== '/' ? u.pathname : '');
    } catch { return l.url; }
  };

  return (
    <div style={{background:C.surf,border:`1px solid ${C.border}`,borderRadius:12,padding:'16px 18px',marginBottom:14}}>
      <div style={{display:'flex',alignItems:'center',marginBottom:12}}>
        <div style={{color:C.muted,fontSize:11,letterSpacing:'1.5px',textTransform:'uppercase',flex:1}}>Links</div>
        {!adding && <button onClick={()=>{ setAdding(true); setDraft(blankLink); }} style={{background:'none',border:'none',color:C.gold,cursor:'pointer',fontSize:12,fontFamily:"'Jost',sans-serif"}}>+ Add link</button>}
      </div>

      {adding && <LinkForm d={draft} setD={setDraft} onSave={saveNew} onCancel={()=>{ setAdding(false); setDraft(blankLink); }} saveLabel="Add" />}

      {mine.length === 0 && !adding && (
        <div style={{color:C.muted,fontSize:13,fontStyle:'italic',padding:'2px 0'}}>No links yet.</div>
      )}

      {mine.map(l => {
        if (editId === l.id) return <LinkForm key={l.id} d={editDraft} setD={setEditDraft} onSave={saveEdit} onCancel={()=>setEditId(null)} saveLabel="Save" />;
        return (
          <div key={l.id}
            style={{display:'flex',alignItems:'flex-start',gap:8,padding:'9px 0',borderBottom:`1px solid ${C.border}44`}}>
            <button onClick={()=>onToggleStar(l.id)} title={l.starred ? 'Unstar' : 'Star'}
              style={{background:'none',border:'none',cursor:'pointer',fontSize:14,lineHeight:1,padding:'2px 0',flexShrink:0,color:l.starred?C.gold:C.muted,opacity:l.starred?1:0.5}}>
              {l.starred ? '★' : '☆'}
            </button>
            <div style={{flex:1,minWidth:0}}>
              <a href={l.url} target="_blank" rel="noopener noreferrer"
                style={{color:C.text,fontSize:14,textDecoration:'none',display:'block',wordBreak:'break-word'}}
                onMouseEnter={e=>e.currentTarget.style.color=C.gold}
                onMouseLeave={e=>e.currentTarget.style.color=C.text}>
                {linkLabel(l)} <span style={{color:C.muted,fontSize:11}}>↗</span>
              </a>
              {/* No raw-URL line: linkLabel() already shows a readable label
                  (title, or a tidied host/path) and it's the clickable link, so
                  a second URL line would just eat space — these list-manage URLs
                  are enormous. */}
              {l.note && <div style={{color:C.muted,fontSize:12,marginTop:3,fontStyle:'italic'}}>{l.note}</div>}
            </div>
            <RowActions onEdit={()=>startEdit(l)} onRemove={()=>onDelete(l.id)} removeTitle="Remove this link" />
          </div>
        );
      })}
    </div>
  );
}

export function ContactDatesCard({ anchor, contactDates, onAdd, onUpdate, onRemove }) {
  const mine = useMemo(() => {
    const list = contactDates.filter(d =>
      anchor.personId ? d.personId === anchor.personId : d.orgId === anchor.orgId);
    return list.slice().sort((a, b) => {
      const ia = contactDateInfo(a.date, a.recurring);
      const ib = contactDateInfo(b.date, b.recurring);
      const da = ia ? ia.days : 99999;
      const db = ib ? ib.days : 99999;
      if (da !== db) return da - db;
      return (a.date || '').localeCompare(b.date || '');
    });
  }, [contactDates, anchor]);

  const blank = { label: '', date: '', recurring: true, note: '' };
  const [adding, setAdding] = useState(false);
  const [draft, setDraft] = useState(blank);
  const [editId, setEditId] = useState(null);
  const [editDraft, setEditDraft] = useState(blank);
  const [busy, setBusy] = useState(false);

  const canSave = (d) => d.label.trim() && d.date;

  const saveNew = async () => {
    if (!canSave(draft) || busy) return;
    setBusy(true);
    try {
      await onAdd({ ...anchor, label: draft.label.trim(), date: draft.date, recurring: draft.recurring, note: draft.note.trim() });
      setDraft(blank); setAdding(false);
    } finally { setBusy(false); }
  };
  const startEdit = (d) => { setEditId(d.id); setEditDraft({ label: d.label, date: d.date, recurring: d.recurring, note: d.note || '' }); };
  const saveEdit = () => {
    if (!canSave(editDraft)) return;
    onUpdate(editId, { ...anchor, label: editDraft.label.trim(), date: editDraft.date, recurring: editDraft.recurring, note: editDraft.note.trim() });
    setEditId(null);
  };

  return (
    <div style={{background:C.surf,border:`1px solid ${C.border}`,borderRadius:12,padding:'16px 18px',marginBottom:14}}>
      <div style={{display:'flex',alignItems:'center',marginBottom:12}}>
        <div style={{color:C.muted,fontSize:11,letterSpacing:'1.5px',textTransform:'uppercase',flex:1}}>Dates & anniversaries</div>
        {!adding && <button onClick={()=>{ setAdding(true); setDraft(blank); }} style={{background:'none',border:'none',color:C.gold,cursor:'pointer',fontSize:12,fontFamily:"'Jost',sans-serif"}}>+ Add date</button>}
      </div>

      {adding && <DateForm d={draft} setD={setDraft} onSave={saveNew} onCancel={()=>{ setAdding(false); setDraft(blank); }} saveLabel="Add" />}

      {mine.length === 0 && !adding && (
        <div style={{color:C.muted,fontSize:13,fontStyle:'italic',padding:'2px 0'}}>No dates yet.</div>
      )}

      {mine.map(d => {
        if (editId === d.id) return <DateForm key={d.id} d={editDraft} setD={setEditDraft} onSave={saveEdit} onCancel={()=>setEditId(null)} saveLabel="Save" />;
        const info = contactDateInfo(d.date, d.recurring);
        const soon = info && info.days >= 0 && info.days <= 14;
        let when = '';
        if (info) {
          if (info.recurring) when = info.days === 0 ? 'today' : `in ${info.days} ${info.days===1?'day':'days'}`;
          else if (info.days === 0) when = 'today';
          else when = info.days > 0 ? `in ${info.days} ${info.days===1?'day':'days'}` : `${Math.abs(info.days)} ${Math.abs(info.days)===1?'day':'days'} ago`;
        }
        return (
          <div key={d.id} style={{display:'flex',alignItems:'flex-start',gap:8,padding:'9px 0',borderBottom:`1px solid ${C.border}44`}}>
            <div style={{flex:1,minWidth:0}}>
              <div style={{color:C.text,fontSize:14}}>
                {d.recurring ? '↻ ' : ''}{d.label}
                {info && info.recurring && info.years > 0 && <span style={{color:C.muted,fontSize:12}}> · {info.years} {info.years===1?'yr':'yrs'}</span>}
              </div>
              <div style={{color:C.muted,fontSize:12,marginTop:2}}>
                {fmt(d.date)}{when && <span style={{color:soon?C.gold:C.muted}}> · {when}</span>}
              </div>
              {d.note && <div style={{color:C.muted,fontSize:12,marginTop:3,fontStyle:'italic'}}>{d.note}</div>}
            </div>
            <RowActions onEdit={()=>startEdit(d)} onRemove={()=>onRemove(d.id)} removeTitle="Remove this date" />
          </div>
        );
      })}
    </div>
  );
}


export function PersonDetail({ person, org, pNotes, pClasses, attendance, packages, classes, notes=[], forms=[], orgs, nav, backInfo, highlightNoteId, emailTemplates=[], onSaveAsTemplate, people, households, householdMembers, contactDates=[], practiceLogs=[], onCreateHousehold, onRenameHousehold, onSetHouseholdParent, onDeleteHousehold, onAddHouseholdMember, onCreatePersonForHousehold, onUpdateMemberRelationship, onRemoveHouseholdMember, onAddContactDate, onUpdateContactDate, onRemoveContactDate, onAddNote, onAddToCalendar, onSendEmail, onSetPrimaryEmail = null, onEdit, onAddPackage, onEditPackage, onUseSession, onReturnSession, onToggleImportant, onClearAction, onReopenNote, onDeleteNote, onUpdateActionDate, onEditNote, onBook, links=[], onAddLink, onUpdateLink, onDeleteLink, onToggleLinkStar }) {
  const isMobile = useIsMobile();  const [addKind, setAddKind] = useState(null);  // null | 'note' | 'call' | 'email' | 'meeting'
  const [menuOpen, setMenuOpen] = useState(false);  // controls the "+ Log ▾" dropdown
  const menuRef = useRef(null);
  const [composeOpen, setComposeOpen] = useState(false);  // adhoc email compose modal
  // Reply-from-record: opens the compose modal pre-threaded onto an email
  // card's conversation. inReplyTo prefers external_id but falls back to
  // raw_headers.brevo_message_id — group fan-out siblings carry null
  // external_id (unique index), yet still know their Message-ID.
  const [replyCtx, setReplyCtx] = useState(null);  // { initialSubject, threadId, inReplyTo, draftKey } | null
  const startReply = (n) => {
    const base = (n.subject || '').replace(/^\s*(re:\s*)+/i, '').trim();
    setReplyCtx({
      initialSubject: base ? `Re: ${base}` : '',
      threadId: n.threadId || undefined,
      inReplyTo: n.externalId || (n.rawHeaders && n.rawHeaders.brevo_message_id) || undefined,
      draftKey: `felt.compose.reply.${n.threadId || n.id}`,
    });
  };
  // Forward-from-record: opens the compose modal seeded with a quoted copy of
  // this email, addressed to nobody (you pick the new recipient). Deliberately
  // NOT a reply — threadId/inReplyTo are left undefined so the worker mints a
  // fresh thread rather than grafting the forward onto the original
  // conversation. Body is text-only for now (source is the stored `text`,
  // which is truncated to 5000 chars on very long inbound mail — acceptable
  // for v1; html_body carry-over is a later pass). Fresh draftKey per source
  // message so a half-typed forward doesn't collide with a reply draft.
  const startForward = (n) => {
    const base = (n.subject || '').replace(/^\s*((re|fwd?):\s*)+/i, '').trim();
    const hdr = [
      '---------- Forwarded message ----------',
      n.fromEmail ? `From: ${n.fromEmail}` : null,
      n.date ? `Date: ${fmt(n.date)}` : null,
      n.subject ? `Subject: ${n.subject}` : null,
      n.toEmail ? `To: ${n.toEmail}` : null,
    ].filter(Boolean).join('\n');
    setReplyCtx({
      initialSubject: base ? `Fwd: ${base}` : 'Fwd:',
      initialBody: `\n\n${hdr}\n\n${n.text || ''}`,
      threadId: undefined,
      inReplyTo: undefined,
      forwardBlank: true,  // start with NO recipient — a forward goes to someone new
      draftKey: `felt.compose.fwd.${n.id}`,
    });
  };
  // Deep-link into ThreadsView with the conversation pre-selected. Gated:
  // ThreadsView only lists threads with at least one inbound message, so the
  // button appears only when the FULL notes array (not just this person's
  // rows — another participant's reply counts) shows the thread is live.
  // Solo inbound emails (no thread_id) deep-link via their solo key.
  const liveThreadIds = useMemo(() => new Set(
    notes.filter(n => n.kind === 'email' && n.direction === 'inbound' && n.threadId)
      .map(n => n.threadId)), [notes]);
  const openThread = (n) => nav('threads', { threadKey: n.threadId ? `t:${n.threadId}` : `solo:${n.id}` });
  // Reply all from a comms card: gather the WHOLE thread's rows from the full
  // notes array (another participant's messages count — this person's rows
  // alone would miss them), derive everyone via the shared helper, prefill
  // the compose modal. Gated to threads with >1 distinct participant — on a
  // 1:1 thread the button would just be Reply with extra steps.
  const personByIdMap = useMemo(() => Object.fromEntries(people.map(p => [p.id, p])), [people]);
  const threadParticipantCount = useMemo(() => {
    const m = new Map();
    notes.forEach(x => {
      if (x.kind !== 'email' || !x.threadId) return;
      const s = m.get(x.threadId) || new Set();
      if (x.personId) s.add(`p:${x.personId}`);
      else {
        const a = String(x.direction === 'outbound' ? x.toEmail : x.fromEmail || '').trim().toLowerCase();
        if (a) s.add(`e:${a}`);
      }
      m.set(x.threadId, s);
    });
    return m;
  }, [notes]);
  const canReplyAll = (n) => n.kind === 'email' && n.threadId &&
    (threadParticipantCount.get(n.threadId)?.size || 0) > 1;
  const startReplyAll = (n) => {
    const threadMsgs = notes
      .filter(x => x.kind === 'email' && x.threadId === n.threadId)
      .sort((a, b) => new Date(a.createdAt || a.date) - new Date(b.createdAt || b.date));
    const recipients = deriveReplyAllRecipients(threadMsgs.length ? threadMsgs : [n], personByIdMap);
    const base = (n.subject || '').replace(/^\s*(re:\s*)+/i, '').trim();
    setReplyCtx({
      initialSubject: base ? `Re: ${base}` : '',
      threadId: n.threadId || undefined,
      inReplyTo: n.externalId || (n.rawHeaders && n.rawHeaders.brevo_message_id) || undefined,
      draftKey: `felt.compose.reply.${n.threadId || n.id}`,
      recipients: recipients || undefined,
    });
  };
  const canOpenThread = (n) => n.kind === 'email' &&
    ((n.threadId && liveThreadIds.has(n.threadId)) || (!n.threadId && n.direction === 'inbound'));
  // Active right-column tab. Persisted so the page reopens on the last-viewed
  // tab (sticky across navigations/sessions, per-device). On mobile a fourth
  // 'bookings' tab joins the row; on desktop bookings live in the left column.
  const [tab, setTab] = useLocalStorage('felt.personDetail.tab', 'notes');
  const [flashId, setFlashId] = useState(null);
  const [filterKind, setFilterKind] = useState('all');
  // "Email titles only" (BUILD-22): emails on the Comms tab fold to one-line
  // titles; click one to open it. Sticky per-device. openEmailIds tracks the
  // ones opened while folded, reset when moving to a different contact. A
  // highlighted note (arriving via highlightNoteId) is opened automatically.
  const [collapseEmails, setCollapseEmails] = useLocalStorage('felt.personDetail.collapseEmails', false);
  const [openEmailIds, setOpenEmailIds] = useState(()=>new Set());
  useEffect(() => { setOpenEmailIds(new Set()); }, [person.id]);
  useEffect(() => {
    if (highlightNoteId) setOpenEmailIds(s => { const n = new Set(s); n.add(highlightNoteId); return n; });
  }, [highlightNoteId]);
  const toggleEmailOpen = (id) => setOpenEmailIds(s => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n; });
  // Which booking rows are expanded to show their session note(s) inline.
  const [bookingNotesOpen, setBookingNotesOpen] = useState(()=>new Set());
  // Bookings tab quick-filter: all | past | future. `today` counts as future
  // (an appointment later today is still upcoming). Persisted per-device so the
  // tab reopens on the last-used filter.
  const [bookingWhen, setBookingWhen] = useLocalStorage('felt.personDetail.bookingWhen', 'all');
  const toggleBookingNotes = (cid) => setBookingNotesOpen(s=>{ const n=new Set(s); n.has(cid)?n.delete(cid):n.add(cid); return n; });
  // Notes shown on a booking row: interaction notes anchored to that session
  // (session_id == classId), plus the session's own reflection (Class Log text),
  // folded in as a synthetic entry so it renders inline like a note. Reflection
  // is why a private session with written-up content lights up even when no
  // classId-anchored interaction note exists.
  const classNotes = (cls) => {
    const cid = cls.id;
    const list = notes.filter(n => n.classId===cid && !['booking','payment'].includes(n.kind));
    if (cls.reflection && cls.reflection.trim()) {
      list.unshift({ id:`reflection-${cid}`, kind:'note', text:cls.reflection, _reflection:true });
    }
    return list;
  };
  // Forms worked in a given class, resolved to their names (read-only display
  // on the Bookings tab — editing forms worked stays on the class detail page's
  // ClassLog). Missing/deleted form ids are silently dropped.
  const formsById = useMemo(() => Object.fromEntries(forms.map(f => [f.id, f])), [forms]);
  const classForms = (cls) => (cls.formsWorked || []).map(id => formsById[id]).filter(Boolean);
  // If the active filter points at a kind with no items (e.g. the last call
  // was deleted and its chip vanished), fall back to showing all — otherwise
  // the user is stranded on an empty list with no chip to click back to.
  // Comms shows human communication only — booking/payment interaction rows are
  // transactional (the booking already appears in the Bookings tab, derived from
  // attendance), so they're filtered out here to keep the comms feed uncluttered.
  // The chip bar already excludes these kinds; this makes the rendered list match.
  // Diary entries (kind='diary') are also excluded from the default/'All' view —
  // they're calendar items, mostly title-only, and would clutter the record.
  // They're reachable via their own Diary chip (diaryNotes below).
  const commsNotes = pNotes.filter(n => !['booking','payment','diary','practice'].includes(n.kind));
  const diaryNotes = pNotes.filter(n => n.kind === 'diary');
  // ── Practice logs (self-logged 5t's sessions). Full per-Tibetan detail comes
  // from the practice_logs table (not interactions), newest first. The tab only
  // appears when this person has logged at least one — same conditional-tab
  // pattern as OrgDetail's Invoices. Anonymous logs (no personId) never reach
  // here; they have no contact to attach to.
  const pPractice = (practiceLogs || [])
    .filter(pl => pl.personId === person.id)
    .sort((a,b) => (b.loggedAt||'').localeCompare(a.loggedAt||''));
  // If the persisted tab is 'practice' but this contact has none, fall back to
  // Comms so the user isn't stranded on a hidden, empty tab (the tab chip only
  // renders when pPractice.length, so without this the active state is orphaned).
  useEffect(() => { if(tab==='practice' && !pPractice.length) setTab('notes'); }, [tab, pPractice.length]);
  // Diary is a valid filter target even though it's not in commsNotes. For every
  // other kind, validity is checked against commsNotes.
  const filterValid = filterKind==='all'
    || (filterKind==='diary' ? diaryNotes.length>0 : commsNotes.some(n => (n.kind||'note')===filterKind));
  const effectiveFilter = filterValid ? filterKind : 'all';
  const visibleNotes = effectiveFilter==='all' ? commsNotes
    : effectiveFilter==='diary' ? diaryNotes
    : commsNotes.filter(n => (n.kind||'note')===effectiveFilter);
  const impNotes = visibleNotes.filter(n=>n.important), regNotes = visibleNotes.filter(n=>!n.important);
  // One comms entry. Emails fold to a title row while "Email titles only" is on
  // (unless opened); an opened one gets a small fold-back link above its card.
  // Everything else renders as the usual NoteCard.
  const renderComm = (n) => {
    const card = <NoteCard key={n.id} note={n} onToggleImportant={onToggleImportant} onClearAction={onClearAction} onReopenNote={onReopenNote} onUpdateActionDate={onUpdateActionDate} onDelete={onDeleteNote} onAddToCalendar={onAddToCalendar} onClick={onEditNote?()=>onEditNote(n):undefined} onReply={n.kind==='email'?startReply:undefined} onReplyAll={canReplyAll(n)?startReplyAll:undefined} onForward={n.kind==='email'?startForward:undefined} onOpenThread={canOpenThread(n)?openThread:undefined} highlight={flashId===n.id} />;
    if (!collapseEmails || n.kind !== 'email') return card;
    if (!openEmailIds.has(n.id)) {
      return <CollapsedEmailRow key={n.id} note={n} highlight={flashId===n.id} onOpen={() => toggleEmailOpen(n.id)} onToggleImportant={onToggleImportant} />;
    }
    return (
      <div key={n.id}>
        <button onClick={() => toggleEmailOpen(n.id)} title="Fold back to the title"
          style={{background:'none',border:'none',color:C.muted,cursor:'pointer',fontSize:11,padding:'0 0 3px 2px',fontFamily:"'Jost',sans-serif",letterSpacing:'0.3px'}}>
          ▾ Collapse
        </button>
        {card}
      </div>
    );
  };

  // ── Household derivation. A contact may belong to MULTIPLE households (the
  // junction table supports it). myMemberships = all this person's junction rows;
  // myHouseholds = the groups they belong to (sorted by name). The card shows
  // one household at a time via a tab selector (activeHouseholdId).
  const myMemberships = (householdMembers || []).filter(m => m.personId === person.id);
  const myHouseholds = myMemberships
    .map(m => (households || []).find(h => h.id === m.householdId))
    .filter(Boolean)
    .sort((a,b) => a.name.localeCompare(b.name));
  const [activeHouseholdId, setActiveHouseholdId] = useState(null);
  // Keep the active selection valid as households are added/removed: default to
  // the first, and fall back if the active one disappears (e.g. left/deleted).
  useEffect(() => {
    if (myHouseholds.length === 0) { if(activeHouseholdId!==null) setActiveHouseholdId(null); return; }
    if (!activeHouseholdId || !myHouseholds.some(h => h.id === activeHouseholdId)) {
      setActiveHouseholdId(myHouseholds[0].id);
    }
  }, [myHouseholds.map(h=>h.id).join(','), activeHouseholdId]);
  const activeHousehold = myHouseholds.find(h => h.id === activeHouseholdId) || myHouseholds[0] || null;
  // Roster builder — members (+ relationship + person record) for any household.
  const rosterFor = (householdId) => (householdMembers || [])
    .filter(m => m.householdId === householdId)
    .map(m => ({ membership: m, person: (people || []).find(p => p.id === m.personId) }))
    .filter(x => x.person)
    .sort((a,b) => a.person.name.localeCompare(b.person.name));
  // Roster of the active household's OWN direct members.
  const householdRoster = activeHousehold ? rosterFor(activeHousehold.id) : [];
  // Child households: the smaller households grouped UNDER the active one (its
  // parent_id points here). Each renders as its own labelled sub-group so an
  // extended family shows its constituent households distinctly rather than as
  // one flat list. Sorted by name; each carries its own roster.
  const childHouseholds = activeHousehold
    ? (households || [])
        .filter(h => h.parentId === activeHousehold.id)
        .sort((a,b) => a.name.localeCompare(b.name))
        .map(h => ({ household: h, roster: rosterFor(h.id) }))
    : [];
  // The greater household this one sits under, if any (for a small "part of …"
  // hint on the child's own card).
  const parentHousehold = activeHousehold?.parentId
    ? (households || []).find(h => h.id === activeHousehold.parentId) || null
    : null;
  // Household modal state: null | { mode:'create' } | { mode:'manage', householdId }
  const [householdModal, setHouseholdModal] = useState(null);
  // The household now lives as a line inside the contact card (both mobile and
  // desktop): collapsed it shows just the name; tapping reveals the roster,
  // the +household/Manage controls, and (when multiple) the household tabs.
  const [householdExpanded, setHouseholdExpanded] = useState(false);
  // Contact Info card collapse — persisted per-device so the card reopens in
  // its last state. Collapsed → header (avatar + name) only; the body and the
  // household line are hidden.
  const [infoOpen, setInfoOpen] = useLocalStorage('felt.personDetail.infoOpen', true);
  const pPkgs=packages.filter(pk=>pk.personId===person.id);
  // Payments tab data: three sources merged into one chronological list —
  //   • drop-in payments  (attendance.paymentStatus==='paid', has paidAmount)
  //   • package purchases (packages with a purchase date / amount)
  //   • unpaid-but-owed   (attendance.paymentStatus==='unpaid' on a class with a
  //                         rate > 0, i.e. money outstanding for a session)
  // Package-funded sessions aren't listed individually here — they're covered by
  // the package purchase row (the lump payment); listing each deduction too would
  // double-count money. Each entry has a stable id so it can expand inline.
  const pAttendance = attendance.filter(a => a.personId === person.id);
  const pPayments = useMemo(() => {
    const rows = [];
    pAttendance.forEach(a => {
      const cls = classes.find(c => c.id === a.classId);
      if (!cls) return;
      if (a.paymentStatus === 'paid') {
        rows.push({ id:`drop_${a.id}`, kind:'drop_in', date:cls.date, amount:a.paidAmount ?? null,
          title:cls.name, classId:cls.id, status:'paid', paidVia:a.paidVia, paidDate:a.paidDate });
      } else if (a.paymentStatus !== 'package') {
        // unpaid (or any non-package, non-paid status) — owed iff the class has a rate
        const owed = (cls.paymentModel !== 'org') ? (cls.rate || 0) : 0;
        if (owed > 0) {
          rows.push({ id:`owed_${a.id}`, kind:'owed', date:cls.date, amount:owed,
            title:cls.name, classId:cls.id, status:'unpaid' });
        }
      }
    });
    pPkgs.forEach(pk => {
      if (pk.datePurchased || pk.amountPaid) {
        rows.push({ id:`pkg_${pk.id}`, kind:'package', date:pk.datePurchased, amount:pk.amountPaid ?? null,
          title:pk.name, packageId:pk.id, paidVia:pk.paidVia, status:'paid' });
      }
    });
    return rows.sort((x,y)=> new Date(y.date||0) - new Date(x.date||0));
  }, [pAttendance, pPkgs, classes]);
  const paidTotal = pPayments.filter(r=>r.status==='paid').reduce((s,r)=>s+(r.amount||0),0);
  const owedTotal = pPayments.filter(r=>r.status==='unpaid').reduce((s,r)=>s+(r.amount||0),0);
  const [expandedPays, setExpandedPays] = useState(()=>new Set());
  const togglePay = (id) => setExpandedPays(prev => { const n=new Set(prev); n.has(id)?n.delete(id):n.add(id); return n; });
  // Packages collapse by default — summary only (header + progress bar). Click expands
  // to reveal linked sessions, manual offset controls, and notes. After 5 packages,
  // the list itself becomes scrollable (mirrors the class-history cap pattern).
  const [expandedPkgs, setExpandedPkgs] = useState(()=>new Set());
  const togglePkg = (id) => setExpandedPkgs(prev => {
    const next = new Set(prev);
    if(next.has(id)) next.delete(id); else next.add(id);
    return next;
  });

  // Bookings list, shared between the desktop left-column card and the mobile
  // tab. `scroll` caps height + scrolls (desktop card); off-mobile the tab body
  // grows naturally. Logic is identical to the previous inline render.
  const bookingsList = (scroll) => {
    const todayStr = today();
    // today counts as future — an appointment later today is still upcoming.
    const filtered = bookingWhen==='future' ? pClasses.filter(c=>c.date>=todayStr)
                   : bookingWhen==='past'   ? pClasses.filter(c=>c.date<todayStr)
                   : pClasses;
    // Future reads more naturally soonest-first; all/past stay newest-first
    // (pClasses arrives newest-first from the parent).
    const rows = bookingWhen==='future' ? [...filtered].sort((a,b)=>a.date.localeCompare(b.date)) : filtered;
    const pills = [
      {v:'all',    l:'All',    n:pClasses.length},
      {v:'past',   l:'Past',   n:pClasses.filter(c=>c.date<todayStr).length},
      {v:'future', l:'Future', n:pClasses.filter(c=>c.date>=todayStr).length},
    ];
    return (
      <>
      {pClasses.length > 0 && (
        <div style={{display:'flex',gap:6,marginBottom:12,flexWrap:'wrap'}}>
          {pills.map(p=>{
            const on = bookingWhen===p.v;
            return (
              <button key={p.v} onClick={()=>setBookingWhen(p.v)}
                style={{background:on?C.gold+'22':C.card,border:`1px solid ${on?C.gold:C.border}`,
                  color:on?C.gold:C.muted,cursor:'pointer',borderRadius:20,fontSize:11,
                  padding:'4px 12px',fontFamily:"'Jost',sans-serif",letterSpacing:'0.3px',
                  transition:'all 0.12s'}}>
                {p.l} <span style={{opacity:0.7}}>{p.n}</span>
              </button>
            );
          })}
        </div>
      )}
      {rows.length ? (
      <div style={scroll ? {maxHeight:304,overflowY:'auto',paddingRight:4} : undefined}>
        {rows.map(c=>{
          const att=attendance.find(a=>a.classId===c.id&&a.personId===person.id);
          // Light payment-status hint. Jesse is undecided on showing this —
          // to remove it, delete the `payInfo`/`payHint` lines and the
          // {payHint} span below; nothing else depends on them.
          const ps = att?.paymentStatus || 'unpaid';
          // Org-billed classes: the organisation is invoiced, so an individual
          // attendee never "owes" — don't show an unpaid/paid hint for them.
          const orgBilled = c.paymentModel === 'org';
          const payInfo = ps==='paid' ? {t:'paid', c:C.green} : ps==='package' ? {t:'pkg', c:C.blue} : {t:'unpaid', c:C.muted};
          const payHint = orgBilled ? null : <span style={{fontSize:10,color:payInfo.c,opacity:0.85,letterSpacing:'0.3px'}}>{payInfo.t}</span>;
          const cn = classNotes(c);
          const cf = classForms(c);
          const open = bookingNotesOpen.has(c.id);
          // Expand toggle now fires on notes OR forms-worked, not notes alone —
          // a session can have forms tagged with no reflection/notes written yet.
          const hasExpandable = cn.length>0 || cf.length>0;
          const previewText = cn[0]?.text || (cf.length ? `Worked: ${cf.map(f=>f.name).join(', ')}` : '');
          // Web-booking badge: true if a booking interaction exists for this
          // person+session that was made online (form-worker writes "via the
          // website" into the booking interaction text). The booking itself is
          // shown here via the derived attendance row; this badge just marks
          // provenance so online self-bookings are distinguishable from manual.
          const webBooked = notes.some(n => n.kind==='booking' && n.classId===c.id
            && (n.personId===person.id || !n.personId)
            && /via the website/i.test(n.text||''));
          return (<div key={c.id}>
            <div onClick={()=>nav('class_detail',{classId:c.id})} style={{display:'flex',justifyContent:'space-between',alignItems:'center',padding:'8px 0',borderBottom:open?'none':`1px solid ${C.border}`,cursor:'pointer'}}><div><div style={{color:C.text,fontSize:13}}>{c.name}</div><div style={{color:C.muted,fontSize:11}}>{fmt(c.date)}</div></div><div style={{display:'flex',alignItems:'center',gap:8,flexShrink:0}}>{webBooked&&<span title="Booked online via the website" style={{fontSize:9,fontWeight:600,letterSpacing:'0.4px',textTransform:'uppercase',color:INTERACTION_KINDS.booking.color,background:INTERACTION_KINDS.booking.bg,border:`1px solid ${INTERACTION_KINDS.booking.color}33`,borderRadius:4,padding:'2px 6px'}}>🌐 Web</span>}<NoteIndicator count={hasExpandable ? (cn.length||1) : 0} expanded={open} previewText={previewText} onToggle={()=>toggleBookingNotes(c.id)} />{payHint}<div title={att?.attended?'Attended':'Did not attend'} style={{width:8,height:8,borderRadius:'50%',background:att?.attended?C.green:C.red}} /></div></div>
            {open && hasExpandable && (
              <div style={{background:C.surf,borderBottom:`1px solid ${C.border}`,padding:'8px 10px 10px',marginBottom:0}} onClick={e=>e.stopPropagation()}>
                {cf.length>0 && (
                  <div style={{display:'flex',flexWrap:'wrap',gap:5,padding:'4px 0 8px'}}>
                    {cf.map(f=>(
                      <span key={f.id} style={{background:C.goldBg,border:`1px solid ${C.gold}55`,color:C.gold,borderRadius:20,fontSize:11,fontWeight:500,padding:'2px 9px',letterSpacing:'0.2px'}}>{f.name}</span>
                    ))}
                  </div>
                )}
                {cn.map(n=>(
                  <div key={n.id} style={{display:'flex',gap:7,padding:'4px 0',color:C.text,fontSize:12,lineHeight:1.55}}>
                    <span style={{opacity:0.7,flexShrink:0}}>{n._reflection?'📔':(INTERACTION_KINDS[n.kind]||INTERACTION_KINDS.note).icon}</span>
                    <span>{n.text}</span>
                  </div>
                ))}
                <div onClick={()=>nav('class_detail',{classId:c.id})} style={{marginTop:6,color:C.blue,fontSize:11,cursor:'pointer',display:'inline-block'}}>
                  Open session →
                </div>
              </div>
            )}
          </div>);
        })}
      </div>
      ) : <div style={{color:C.muted,fontSize:13}}>{pClasses.length ? `No ${bookingWhen==='past'?'past':'future'} bookings` : 'No bookings yet'}</div>}
      </>
    );
  };

  // Household block — rendered as a line inside the contact card, beneath the
  // person notes, on both mobile and desktop. Collapsed: "HOUSEHOLD  <name>"
  // with a chevron. Expanded in place: reveals +household/Manage controls, the
  // household tab row (when in more than one), and the roster. Tapping the line
  // toggles. The whole thing is hidden when the contact card is collapsed.
  const householdBlock = () => (
    <div style={{borderTop:`1px solid ${C.border}`,marginTop:14,paddingTop:12}}>
      {/* Tappable summary line */}
      <div onClick={()=>setHouseholdExpanded(v=>!v)}
        style={{display:'flex',alignItems:'center',justifyContent:'space-between',gap:8,cursor:'pointer'}}>
        <div style={{minWidth:0}}>
          <div style={{color:C.muted,fontSize:10,letterSpacing:'0.5px',marginBottom:3}}>{myHouseholds.length>1?'HOUSEHOLDS':'HOUSEHOLD'}</div>
          <div style={{color:C.text,fontSize:14,fontWeight:500,whiteSpace:'nowrap',overflow:'hidden',textOverflow:'ellipsis'}}>
            {activeHousehold ? (myHouseholds.length>1 ? `${myHouseholds.length} households` : activeHousehold.name) : <span style={{color:C.muted,fontWeight:400}}>Not in a household</span>}
          </div>
        </div>
        <span aria-hidden="true" style={{color:C.muted,fontSize:11,flexShrink:0,transition:'transform 0.18s',transform:householdExpanded?'rotate(0deg)':'rotate(-90deg)',display:'inline-block'}}>▾</span>
      </div>
      {/* Expanded body */}
      {householdExpanded && (
        <div style={{marginTop:12}}>
          {/* +household / Manage controls */}
          <div style={{display:'flex',alignItems:'center',gap:12,justifyContent:'flex-end',marginBottom:10}}>
            {myHouseholds.length>0 && <span style={{color:C.muted,fontSize:11,cursor:'pointer'}} onClick={(e)=>{e.stopPropagation();setHouseholdModal({mode:'create'});}} title="Create another household">+ household</span>}
            {activeHousehold && <span style={{color:C.muted,fontSize:11,cursor:'pointer'}} onClick={(e)=>{e.stopPropagation();setHouseholdModal({mode:'manage',householdId:activeHousehold.id});}}>Manage</span>}
          </div>
          {/* Tab row — only when the contact is in more than one household */}
          {myHouseholds.length>1 && (
            <div style={{display:'flex',gap:6,flexWrap:'wrap',marginBottom:12}}>
              {myHouseholds.map(h=>{
                const active=h.id===activeHousehold?.id;
                return <button key={h.id} onClick={()=>setActiveHouseholdId(h.id)} style={{background:active?C.goldBg:'transparent',color:active?C.gold:C.muted,border:`1px solid ${active?C.gold+'88':C.border}`,borderRadius:4,fontSize:11,fontWeight:500,letterSpacing:'0.3px',padding:'4px 10px',cursor:'pointer',fontFamily:"'Jost',sans-serif",maxWidth:140,whiteSpace:'nowrap',overflow:'hidden',textOverflow:'ellipsis'}}>{h.name}</button>;
              })}
            </div>
          )}
          {activeHousehold ? (() => {
            // One member row. Shared between the household's own roster and each
            // child sub-group so they look identical. `self` greys out + disables
            // navigation for the contact whose page we're already on.
            const memberRow = ({ membership, person: mp }) => {
              const isSelf = mp.id === person.id;
              const b = mp.dateOfBirth ? birthdayInfo(mp.dateOfBirth) : null;
              return (
                <div key={membership.id}
                  onClick={isSelf ? undefined : ()=>nav('person_detail',{personId:mp.id})}
                  style={{display:'flex',alignItems:'center',justifyContent:'space-between',gap:8,padding:'7px 0',borderBottom:`1px solid ${C.border}`,cursor:isSelf?'default':'pointer'}}>
                  <div style={{minWidth:0}}>
                    <div style={{color:isSelf?C.muted:C.blue,fontSize:13,fontWeight:isSelf?400:500,whiteSpace:'nowrap',overflow:'hidden',textOverflow:'ellipsis'}}>
                      {mp.name}{isSelf && <span style={{color:C.muted,fontSize:11,fontStyle:'italic'}}> · this contact</span>}
                    </div>
                    <div style={{color:C.muted,fontSize:11}}>
                      {RELATIONSHIP_LABELS[membership.relationship] || 'Other'}
                      {b && <span style={{color:b.days<=30?C.gold:C.muted,marginLeft:6}}>· {b.label}</span>}
                    </div>
                  </div>
                </div>
              );
            };
            const hasOwnMembers = householdRoster.length > 1;
            const hasChildren = childHouseholds.length > 0;
            return (
              <>
                {/* "Part of a greater household" hint — shown on a child's own
                    card so the hierarchy is visible from either direction. */}
                {parentHousehold && (
                  <div style={{color:C.muted,fontSize:11,marginBottom:10,fontStyle:'italic'}}>
                    Part of <span style={{color:C.blue,cursor:'pointer',fontStyle:'normal'}}
                      onClick={()=>setHouseholdModal({mode:'manage',householdId:parentHousehold.id})}>{parentHousehold.name}</span>
                  </div>
                )}

                {/* This household's own direct members. */}
                {hasOwnMembers ? (
                  <div style={{display:'flex',flexDirection:'column',gap:2}}>
                    {householdRoster.map(memberRow)}
                  </div>
                ) : !hasChildren ? (
                  <div style={{color:C.muted,fontSize:13}}>Just this contact so far. <span style={{color:C.blue,cursor:'pointer'}} onClick={()=>setHouseholdModal({mode:'manage',householdId:activeHousehold.id})}>Add someone →</span></div>
                ) : null}

                {/* Child households — each its own labelled sub-group. This is
                    the "sub-households shown as distinct groups within it" view:
                    a greater household surfaces its constituent households
                    separately rather than flattening everyone into one list. */}
                {hasChildren && (
                  <div style={{marginTop:hasOwnMembers?14:0,display:'flex',flexDirection:'column',gap:12}}>
                    {childHouseholds.map(({ household: ch, roster: chRoster }) => (
                      <div key={ch.id} style={{border:`1px solid ${C.border}`,borderRadius:6,padding:'10px 12px',background:C.card}}>
                        <div style={{display:'flex',alignItems:'center',justifyContent:'space-between',gap:8,marginBottom:6}}>
                          <div style={{color:C.text,fontSize:12,fontWeight:600,letterSpacing:'0.3px',whiteSpace:'nowrap',overflow:'hidden',textOverflow:'ellipsis'}}>{ch.name}</div>
                          <span style={{color:C.muted,fontSize:11,cursor:'pointer',flexShrink:0}}
                            onClick={()=>setHouseholdModal({mode:'manage',householdId:ch.id})}>Manage</span>
                        </div>
                        {chRoster.length > 0 ? (
                          <div style={{display:'flex',flexDirection:'column',gap:2}}>
                            {chRoster.map(memberRow)}
                          </div>
                        ) : (
                          <div style={{color:C.muted,fontSize:12,fontStyle:'italic'}}>No members yet.</div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </>
            );
          })() : (
            <Btn small onClick={()=>setHouseholdModal({mode:'create'})}>+ Create household</Btn>
          )}
        </div>
      )}
    </div>
  );

  // When arriving with a highlightNoteId, switch to notes tab, scroll the note
  // into view, flash for ~1.6s. Uses block:'nearest' (not 'center') so we
  // scroll the *minimum* needed: a note already on-screen doesn't move, and a
  // note below the fold is brought just into view rather than yanked to the
  // middle of the viewport — which previously pushed the back button far out
  // of reach and felt like the page was stuck. We also only scroll when the
  // note is actually outside the viewport, so short contacts don't jump at all.
  useEffect(()=>{
    if(!highlightNoteId) return;
    setTab('notes');
    setFlashId(highlightNoteId);
    const t1 = setTimeout(()=>{
      const el = document.querySelector(`[data-note-id="${highlightNoteId}"]`);
      if(el){
        const r = el.getBoundingClientRect();
        const offscreen = r.top < 0 || r.bottom > window.innerHeight;
        if(offscreen) el.scrollIntoView({behavior:'smooth', block:'nearest'});
      }
    }, 80);
    const t2 = setTimeout(()=>setFlashId(null), 1800);
    return ()=>{ clearTimeout(t1); clearTimeout(t2); };
  }, [highlightNoteId]);

  // Close the "+ Log" dropdown when the user clicks outside it or hits Escape.
  useEffect(()=>{
    if(!menuOpen) return;
    const onDoc = (e) => {
      if(menuRef.current && !menuRef.current.contains(e.target)) setMenuOpen(false);
    };
    const onKey = (e) => { if(e.key==='Escape') setMenuOpen(false); };
    document.addEventListener('mousedown', onDoc);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDoc);
      document.removeEventListener('keydown', onKey);
    };
  }, [menuOpen]);

  return (
    <>
    <div style={{padding: isMobile ? '12px 12px 24px' : '32px 36px',maxWidth:940}}>
      <PageHead sticky back={backInfo?.label} onBack={backInfo?.onBack} action={<><Btn small={isMobile} onClick={onBook}>+ Book</Btn><Btn small={isMobile} variant="secondary" onClick={onEdit}>Edit</Btn></>}>{person.name}</PageHead>
      <div style={{display:'grid',gridTemplateColumns: isMobile ? '1fr' : '280px 1fr',gap: isMobile ? 14 : 24}}>
        <div>
          {/* Contact Info card — collapsible to a header (avatar + name). Header
              is sticky so it stays reachable while the body/tabs scroll. The
              household now lives inside this card as a line beneath the notes. */}
          <div style={{background:C.card,border:`1px solid ${C.border}`,borderRadius:8,marginBottom:14,overflow:'hidden'}}>
            <div onClick={()=>setInfoOpen(v=>!v)}
              style={{position: isMobile ? 'static' : 'sticky',top: isMobile?97:0,zIndex:4,background:C.card,display:'flex',alignItems:'center',gap:12,padding:'16px 20px',cursor:'pointer',borderBottom: infoOpen?`1px solid ${C.border}`:'none'}}>
              <Avatar name={person.name} size={infoOpen?50:38} role={primaryRole(person)} />
              <div style={{flex:1,minWidth:0}}>
                <div style={{color:C.text,fontSize:16,fontWeight:500,whiteSpace:'nowrap',overflow:'hidden',textOverflow:'ellipsis'}}>{person.name}</div>
                {infoOpen && <div style={{display:'flex',gap:4,flexWrap:'wrap',marginTop:6}}>{person.roles.map(r=><RoleBadge key={r} role={r} />)}</div>}
              </div>
              <span aria-hidden="true" style={{color:C.muted,fontSize:12,flexShrink:0,transition:'transform 0.18s',transform:infoOpen?'rotate(0deg)':'rotate(-90deg)',display:'inline-block'}}>▾</span>
            </div>
            {infoOpen && <div style={{padding:'12px 20px 20px'}}>
            <div style={{display:'flex',flexDirection:'column',gap:10}}>
              {(person.emails?.length > 0 || person.email) && <div>
                <div style={{color:C.muted,fontSize:10,marginBottom:2}}>EMAIL{(person.emails?.length||0) > 1 ? 'S' : ''}</div>
                {person.emails?.length > 0 ? (
                  <div style={{display:'flex',flexDirection:'column',gap:3}}>
                    {[...person.emails].sort((a,b)=>(b.isPrimary?1:0)-(a.isPrimary?1:0)).map(e => (
                      <div key={e.id} style={{display:'flex',gap:6,alignItems:'center'}}>
                        <span style={{color:C.gold,fontSize:13,wordBreak:'break-all'}}>{e.email}</span>
                        {e.isPrimary && person.emails.length > 1 && <span style={{color:C.gold+'aa',fontSize:9,letterSpacing:'0.5px'}}>PRIMARY</span>}
                      </div>
                    ))}
                  </div>
                ) : (
                  <div style={{color:C.gold,fontSize:13}}>{person.email}</div>
                )}
              </div>}
              {person.phone&&<div><div style={{color:C.muted,fontSize:10,marginBottom:2}}>PHONE</div><div style={{color:C.text,fontSize:13}}>{person.phone}</div></div>}
              {person.website&&<div><div style={{color:C.muted,fontSize:10,marginBottom:2}}>WEBSITE</div><a href={/^https?:\/\//i.test(person.website)?person.website:`https://${person.website}`} target="_blank" rel="noopener noreferrer" style={{color:C.blue,fontSize:13,textDecoration:'none',wordBreak:'break-all'}}>{person.website}</a></div>}
              {person.address&&<div><div style={{color:C.muted,fontSize:10,marginBottom:2}}>ADDRESS</div><div style={{color:C.text,fontSize:13}}>{person.address}</div></div>}
              {person.dateOfBirth&&(()=>{const b=birthdayInfo(person.dateOfBirth);return <div><div style={{color:C.muted,fontSize:10,marginBottom:2}}>DATE OF BIRTH</div><div style={{color:C.text,fontSize:13}}>{fmtDayMonth(person.dateOfBirth)}{b&&<span style={{color:b.days<=30?C.gold:C.muted,fontSize:12,marginLeft:8}}>· {b.label}</span>}</div></div>;})()}
              {(person.emergencyContactName||person.emergencyContactPhone)&&<div>
                <div style={{color:C.muted,fontSize:10,marginBottom:2}}>IN CASE OF EMERGENCY</div>
                <div style={{color:C.text,fontSize:13}}>{person.emergencyContactName||'—'}{person.emergencyContactRelationship&&<span style={{color:C.muted,fontSize:12}}> · {person.emergencyContactRelationship}</span>}</div>
                {person.emergencyContactPhone&&<a href={`tel:${person.emergencyContactPhone.replace(/\s+/g,'')}`} style={{color:C.gold,fontSize:13,textDecoration:'none'}}>{person.emergencyContactPhone}</a>}
              </div>}
              {org&&<div><div style={{color:C.muted,fontSize:10,marginBottom:2}}>ORGANISATION</div><div style={{color:C.blue,fontSize:13,cursor:'pointer'}} onClick={()=>nav('org_detail',{orgId:org.id})}>{org.name}</div></div>}
              {/* STATUS & SOURCE: desktop only — on mobile they crowd out
                  the genuinely useful contact details (email/phone). Still
                  editable via the Edit screen on any device. */}
              {!isMobile && <div><div style={{color:C.muted,fontSize:10,marginBottom:2}}>STATUS</div><div style={{color:person.status==='active'?C.green:person.status==='interested'?C.gold:C.muted,fontSize:13,fontWeight:500}}>{person.status}</div></div>}
              {!isMobile && <div><div style={{color:C.muted,fontSize:10,marginBottom:3}}>SOURCE</div><SourceTag source={person.source} /></div>}
            </div>
            {person.notes&&<div style={{borderTop:`1px solid ${C.border}`,marginTop:14,paddingTop:12,color:C.muted,fontSize:13,lineHeight:1.6}}>{person.notes}</div>}
            {/* HOUSEHOLD — in-card line, beneath notes, expandable in place. */}
            {householdBlock()}
            </div>}
          </div>
          <ContactDatesCard anchor={{personId: person.id}} contactDates={contactDates}
            onAdd={onAddContactDate} onUpdate={onUpdateContactDate} onRemove={onRemoveContactDate} />
          <LinksCard anchor={{personId: person.id}} links={links}
            onAdd={onAddLink} onUpdate={onUpdateLink} onDelete={onDeleteLink} onToggleStar={onToggleLinkStar} />
          {/* Bookings now lives in the right-column tab row on both mobile and
              desktop (Comms · Bookings · Packages · Payments). The old desktop
              left-column card was removed to avoid duplication. */}
        </div>
        <div>
          {isMobile ? (
            <MobileTabBar topOffset={97} active={tab} onChange={setTab} tabs={(() => {
              const t = [
                {id:'notes',    icon:'💬', name:'Comms',    count:commsNotes.length},
                {id:'bookings', icon:'📅', name:'Bookings', count:pClasses.length},
                {id:'packages', icon:'🎟', name:'Packages', count:pPkgs.length},
                {id:'payments', icon:'💷', name:'Payments', count:pPayments.length},
              ];
              // Practice tab only when this person has logged some (same pattern
              // as OrgDetail Invoices) — keeps the bar clean for non-practisers.
              if(pPractice.length) t.push({id:'practice', icon:'🧘', name:'5T', count:pPractice.length});
              return t;
            })()} />
          ) : (
            <Tabs tabs={(() => {
              const t = [{id:'notes',label:`Comms (${commsNotes.length})`},{id:'bookings',label:`Bookings (${pClasses.length})`},{id:'packages',label:`Packages (${pPkgs.length})`},{id:'payments',label:`Payments (${pPayments.length})`}];
              if(pPractice.length) t.push({id:'practice',label:`5T (${pPractice.length})`});
              return t;
            })()} active={tab} onChange={setTab} />
          )}
          {tab==='bookings'&&<>
            {bookingsList(false)}
          </>}
          {tab==='notes'&&<>
            <div style={{display:'flex',alignItems:'center',justifyContent:'space-between',marginBottom:16,gap:12,flexWrap:'wrap'}}>
              <div style={{display:'flex',gap:6,flexWrap:'wrap'}}>
                {(() => {
                  // Comms kinds only — booking/payment are transactional and will
                  // live in their own list (Phase 7), so they're excluded here.
                  // We also hide any chip with zero items so the bar stays short:
                  // only 'All' plus kinds actually present on this contact show.
                  const COMMS_KINDS = ['note','call','email','meeting','form','praise'];
                  const chips = ['all', ...COMMS_KINDS.filter(k => commsNotes.some(n => (n.kind||'note')===k))];
                  // Diary chip appended last, only when diary entries exist. It's
                  // sourced from diaryNotes (excluded from commsNotes), so 'All'
                  // stays diary-free and Diary isolates them.
                  if (diaryNotes.length > 0) chips.push('diary');
                  return chips.map(k => {
                    const active = effectiveFilter === k;
                    const meta = k==='all' ? null : INTERACTION_KINDS[k];
                    const label = k==='all' ? 'All' : k==='diary' ? 'Diary' : meta.label + 's';
                    const icon = k==='all' ? '◯' : meta.icon;
                    const count = k==='all' ? commsNotes.length
                      : k==='diary' ? diaryNotes.length
                      : commsNotes.filter(n=>(n.kind||'note')===k).length;
                    return (
                      <button key={k} onClick={()=>setFilterKind(k)} title={label} style={{
                        background: active ? (meta?meta.bg:C.surf) : 'transparent',
                        color: active ? (meta?meta.color:C.text) : C.muted,
                        border: `1px solid ${active ? (meta?meta.color+'88':C.border) : C.border}`,
                        borderRadius:4, fontSize:11, fontWeight:500, letterSpacing:'0.3px',
                        padding:'4px 10px', cursor:'pointer',
                        fontFamily:"'Jost',sans-serif",
                        display:'inline-flex', alignItems:'center', gap:5,
                      }}>
                        <span style={{fontSize:11,lineHeight:1}}>{icon}</span>
                        <span data-chip-label>{label}</span>
                        <span style={{opacity:0.55,fontSize:10}}>{count}</span>
                      </button>
                    );
                  });
                })()}
                {/* Email titles only (BUILD-22) — shown when the current list has emails. */}
                {visibleNotes.some(n => n.kind === 'email') && (
                  <button onClick={() => { setCollapseEmails(v => !v); setOpenEmailIds(new Set()); }}
                    title={collapseEmails ? 'Show every email in full' : 'Fold emails down to their subject line'}
                    style={{
                      background: collapseEmails ? C.gold+'22' : 'transparent',
                      color: collapseEmails ? C.gold : C.muted,
                      border: `1px solid ${collapseEmails ? C.gold+'88' : C.border}`,
                      borderRadius:4, fontSize:11, fontWeight:500, letterSpacing:'0.3px',
                      padding:'4px 10px', cursor:'pointer', fontFamily:"'Jost',sans-serif",
                      display:'inline-flex', alignItems:'center', gap:5,
                    }}>
                    <span style={{fontSize:11,lineHeight:1}}>☰</span>
                    <span data-chip-label>{collapseEmails ? 'Titles on' : 'Email titles'}</span>
                  </button>
                )}
              </div>
              {/* "+ Log ▾" dropdown — click to open menu, click an item to open
                  the form for that kind. Closes on outside-click or Escape (see
                  useEffect above). Hidden while the form itself is open. */}
              {addKind === null && (
                <div style={{display:'flex',gap:6,alignItems:'center'}}>
                  <Btn small variant="ghost" onClick={()=>setComposeOpen(true)} title={person.email ? `Email ${person.email}` : 'No primary email — set one before sending'}>
                    ✉ Send email
                  </Btn>
                  <div ref={menuRef} style={{position:'relative'}}>
                  <Btn small onClick={()=>setMenuOpen(v=>!v)}>
                    + Log <span style={{opacity:0.6,marginLeft:3,display:'inline-block',transition:'transform 0.15s',transform:menuOpen?'rotate(180deg)':'rotate(0deg)'}}>▾</span>
                  </Btn>
                  {menuOpen && (
                    <div style={{
                      position:'absolute', top:'calc(100% + 4px)', right:0,
                      background:C.card, border:`1px solid ${C.border}`,
                      borderRadius:6, padding:4, minWidth:150, zIndex:10,
                      display:'flex', flexDirection:'column', gap:2,
                      boxShadow:'0 4px 12px rgba(0,0,0,0.35)',
                    }}>
                      {Object.entries(INTERACTION_KINDS)
                        // Loggable comms kinds only. Booking removed per request;
                        // payment is transactional and diary is created via the
                        // calendar (DiaryModal), so neither is hand-logged here.
                        .filter(([k]) => !['booking','payment','diary'].includes(k))
                        .map(([k, meta]) => (
                        <button key={k} onClick={()=>{ setAddKind(k); setMenuOpen(false); }}
                          style={{
                            background:'transparent', border:'none', color:C.text,
                            padding:'8px 12px', borderRadius:4, cursor:'pointer',
                            fontSize:13, fontFamily:"'Jost',sans-serif",
                            display:'flex', alignItems:'center', gap:10,
                            textAlign:'left',
                            transition:'background 0.12s, color 0.12s',
                          }}
                          onMouseEnter={e=>{
                            e.currentTarget.style.background = meta.bg;
                            e.currentTarget.style.color = meta.color;
                          }}
                          onMouseLeave={e=>{
                            e.currentTarget.style.background = 'transparent';
                            e.currentTarget.style.color = C.text;
                          }}>
                          <span style={{fontSize:14,lineHeight:1}}>{meta.icon}</span>
                          <span style={{flex:1}}>{meta.label}</span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
                </div>
              )}
            </div>
            {addKind&&<NoteForm personId={person.id} classId={null} kind={addKind} onSave={n=>{onAddNote(n);setAddKind(null);}} onCancel={()=>setAddKind(null)} />}
            {impNotes.length>0&&<><div style={{color:C.gold,fontSize:10,fontWeight:700,letterSpacing:'1px',marginBottom:8,marginTop:4}}>⚑ IMPORTANT</div>{impNotes.map(renderComm)}{regNotes.length>0&&<div style={{borderTop:`1px solid ${C.border}`,margin:'18px 0',opacity:0.4}} />}</>}
            {regNotes.map(renderComm)}
            {visibleNotes.length===0&&!addKind&&<Empty text={effectiveFilter==='all' ? 'No comms yet' : effectiveFilter==='diary' ? 'No diary entries' : `No ${INTERACTION_KINDS[effectiveFilter].label.toLowerCase()}s logged yet`} />}
          </>}
          {tab==='packages'&&<>
            <div style={{display:'flex',justifyContent:'flex-end',marginBottom:16}}><Btn small onClick={onAddPackage}>+ Add Package</Btn></div>
            {pPkgs.length?(
              // Scroll container kicks in past 5 packages — same pattern as the
              // class-history cap on the info card. Height roughly fits 5
              // collapsed cards plus a hint of the next one.
              <div style={pPkgs.length>5 ? {maxHeight:670,overflowY:'auto',paddingRight:4} : undefined}>
            {pPkgs.map(pk=>{
              const linkedAtt = attendance.filter(a => a.packageId === pk.id);
              const linkedCount = linkedAtt.length;
              const totalUsed = (pk.sessionsUsed || 0) + linkedCount;
              const remaining = pk.type==='monthly_unlimited' ? Infinity : (pk.type==='drop_in' ? Math.max(0,(pk.totalSessions||1)-totalUsed) : Math.max(0, pk.totalSessions - totalUsed));
              const pct = isCountlessPkg(pk.type) ? 100 : Math.round((remaining/pk.totalSessions)*100);
              const pkColor = PKG_TYPES[pk.type]?.color || C.muted;
              const isExpended = remaining<=0;
              return (
                <div key={pk.id} style={{background:C.card,border:`1px solid ${isExpended?C.border:pkColor+'55'}`,borderRadius:8,padding:'16px 20px',marginBottom:12}}>
                  {/* Summary: clicking anywhere in this block toggles expansion.
                      Edit button stops propagation so it doesn't also toggle. */}
                  <div onClick={()=>togglePkg(pk.id)} style={{cursor:'pointer'}}>
                    <div style={{display:'flex',alignItems:'flex-start',justifyContent:'space-between',marginBottom:isCountlessPkg(pk.type)?0:10,gap:12}}>
                      <div><div style={{color:C.text,fontSize:15,fontWeight:500}}>{pk.name}</div><div style={{color:C.muted,fontSize:12,marginTop:2}}>{PKG_TYPES[pk.type]?.label} · {fmt(pk.datePurchased)}{pk.expiresAt && <> · <span style={{color: pk.expiresAt < today() ? C.red : C.muted}}>{pk.expiresAt < today() ? 'expired' : 'expires'} {fmt(pk.expiresAt)}</span></>}</div></div>
                      <div style={{display:'flex',alignItems:'flex-start',gap:10}}>
                        <div style={{textAlign:'right'}}><div style={{color:C.gold,fontSize:14,fontWeight:500}}>£{pk.amountPaid}</div><div style={{color:C.muted,fontSize:11,marginTop:2}}>{PAY_VIA[pk.paidVia]||pk.paidVia}</div></div>
                        <button onClick={(e)=>{e.stopPropagation();onEditPackage(pk.id);}}
                          style={{background:'none',border:`1px solid ${C.border}`,color:C.muted,cursor:'pointer',borderRadius:4,fontSize:11,padding:'3px 9px',fontFamily:"'Jost',sans-serif",flexShrink:0}}>
                          Edit
                        </button>
                        <span aria-hidden="true" style={{color:C.muted,fontSize:11,lineHeight:'22px',transition:'transform 0.18s',transform:expandedPkgs.has(pk.id)?'rotate(0deg)':'rotate(-90deg)',display:'inline-block'}}>▾</span>
                      </div>
                    </div>
                    {pk.type==='monthly_unlimited'&&(
                      <div style={{display:'flex',alignItems:'center',gap:8,marginTop:6}}>
                        <span style={{color:pkColor,fontSize:13,fontWeight:600,letterSpacing:'0.3px'}}>∞ unlimited</span>
                        <span style={{color:C.muted,fontSize:11}}>· {totalUsed} attended</span>
                      </div>
                    )}
                    {!isCountlessPkg(pk.type)&&(
                      <div style={{display:'flex',alignItems:'center',gap:12}}>
                        <div style={{flex:1,height:5,background:C.surf,borderRadius:3,overflow:'hidden'}}><div style={{width:`${pct}%`,height:'100%',background:isExpended?C.red:pkColor,borderRadius:3,transition:'width 0.3s'}} /></div>
                        <div style={{color:isExpended?C.red:pkColor,fontSize:14,fontWeight:600,minWidth:80,textAlign:'right'}}>{remaining}/{pk.totalSessions} left</div>
                      </div>
                    )}
                  </div>
                  {/* Expanded details: linked sessions, manual offset, notes */}
                  {expandedPkgs.has(pk.id) && <>
                  {!isCountlessPkg(pk.type)&&<>
                    {linkedAtt.length>0 && (
                      <div style={{marginTop:12,paddingTop:10,borderTop:`1px solid ${C.border}`}}>
                        <div style={{color:C.muted,fontSize:10,letterSpacing:'0.4px',marginBottom:7}}>LINKED SESSIONS · {linkedCount}</div>
                        <div style={{display:'flex',flexDirection:'column',gap:5}}>
                          {linkedAtt.map(a => {
                            const c = pClasses.find(cl => cl.id === a.classId);
                            if(!c) return null;
                            return (
                              <div key={a.id} onClick={()=>nav('class_detail',{classId:c.id})}
                                style={{display:'flex',alignItems:'center',justifyContent:'space-between',padding:'4px 0',cursor:'pointer',opacity:a.attended?1:0.55}}>
                                <div style={{color:C.text,fontSize:13}}>{c.name}{!a.attended && <span style={{color:C.muted,fontSize:11,fontStyle:'italic',marginLeft:7}}>· no-show</span>}</div>
                                <div style={{color:C.muted,fontSize:12}}>{fmt(c.date)}</div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}
                    {pk.sessionsUsed>0 && (
                      <div style={{display:'flex',justifyContent:'space-between',alignItems:'center',marginTop:10,paddingTop:8,borderTop:`1px solid ${C.border}`}}>
                        <div style={{color:C.muted,fontSize:11,letterSpacing:'0.3px'}}>Manual offset: {pk.sessionsUsed}</div>
                        <div style={{display:'flex',gap:6}}>
                          <button onClick={()=>onReturnSession(pk.id)} style={{background:'none',border:`1px solid ${C.border}`,color:C.muted,cursor:'pointer',borderRadius:4,fontSize:11,padding:'2px 8px',fontFamily:"'Jost',sans-serif"}}>− 1</button>
                        </div>
                      </div>
                    )}
                    {pk.sessionsUsed===0 && (
                      <div style={{display:'flex',justifyContent:'flex-end',marginTop:10,paddingTop:8,borderTop:`1px solid ${C.border}`}}>
                        <button onClick={()=>onUseSession(pk.id)} disabled={isExpended} title="Manual offset for sessions used outside this CRM" style={{background:'none',border:`1px solid ${C.border}`,color:C.muted,cursor:isExpended?'not-allowed':'pointer',borderRadius:4,fontSize:11,padding:'2px 9px',fontFamily:"'Jost',sans-serif",opacity:isExpended?0.5:1}}>+ Manual offset</button>
                      </div>
                    )}
                  </>}
                  {pk.type==='monthly_unlimited'&&linkedAtt.length>0&&(
                    <div style={{marginTop:12,paddingTop:10,borderTop:`1px solid ${C.border}`}}>
                      <div style={{color:C.muted,fontSize:10,letterSpacing:'0.4px',marginBottom:7}}>ATTENDED THIS PERIOD · {linkedCount}</div>
                      <div style={{display:'flex',flexDirection:'column',gap:5}}>
                        {linkedAtt.map(a => {
                          const c = pClasses.find(cl => cl.id === a.classId);
                          if(!c) return null;
                          return (
                            <div key={a.id} onClick={()=>nav('class_detail',{classId:c.id})}
                              style={{display:'flex',alignItems:'center',justifyContent:'space-between',padding:'4px 0',cursor:'pointer',opacity:a.attended?1:0.55}}>
                              <div style={{color:C.text,fontSize:13}}>{c.name}{!a.attended && <span style={{color:C.muted,fontSize:11,fontStyle:'italic',marginLeft:7}}>· no-show</span>}</div>
                              <div style={{color:C.muted,fontSize:12}}>{fmt(c.date)}</div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}
                  {pk.notes&&<div style={{color:C.muted,fontSize:12,marginTop:10,paddingTop:10,borderTop:`1px solid ${C.border}`}}>{pk.notes}</div>}
                  </>}
                </div>
              );
            })}
            </div>
            ):<Empty text="No packages yet" />}
          </>}
          {tab==='payments'&&<>
            {/* Summary line: money in vs outstanding. */}
            <div style={{display:'flex',gap:10,marginBottom:16,flexWrap:'wrap'}}>
              <div style={{flex:1,minWidth:120,background:C.card,border:`1px solid ${C.border}`,borderRadius:8,padding:'10px 14px'}}>
                <div style={{color:C.muted,fontSize:10,letterSpacing:'0.4px',marginBottom:3}}>RECEIVED</div>
                <div style={{color:C.green,fontSize:18,fontWeight:600}}>{fmtMoney(paidTotal)}</div>
              </div>
              <div style={{flex:1,minWidth:120,background:C.card,border:`1px solid ${owedTotal>0?C.red+'55':C.border}`,borderRadius:8,padding:'10px 14px'}}>
                <div style={{color:C.muted,fontSize:10,letterSpacing:'0.4px',marginBottom:3}}>OUTSTANDING</div>
                <div style={{color:owedTotal>0?C.red:C.muted,fontSize:18,fontWeight:600}}>{fmtMoney(owedTotal)}</div>
              </div>
            </div>
            {pPayments.length ? (
              <div style={pPayments.length>8 ? {maxHeight:560,overflowY:'auto',paddingRight:4} : undefined}>
                {pPayments.map(r => {
                  const meta = r.kind==='package' ? {label:'Package', icon:'🎟', color:C.blue}
                             : r.kind==='drop_in' ? {label:'Drop-in', icon:'💷', color:C.green}
                             : {label:'Owed', icon:'⚠', color:C.red};
                  const open = expandedPays.has(r.id);
                  return (
                    <div key={r.id} style={{background:C.card,border:`1px solid ${r.status==='unpaid'?C.red+'44':C.border}`,borderRadius:8,marginBottom:8,overflow:'hidden'}}>
                      <div onClick={()=>togglePay(r.id)} style={{display:'flex',alignItems:'center',gap:12,padding:'11px 14px',cursor:'pointer'}}>
                        <span style={{fontSize:14,width:18,textAlign:'center',flexShrink:0}}>{meta.icon}</span>
                        <div style={{flex:1,minWidth:0}}>
                          <div style={{color:C.text,fontSize:13,fontWeight:500,whiteSpace:'nowrap',overflow:'hidden',textOverflow:'ellipsis'}}>{r.title}</div>
                          <div style={{color:C.muted,fontSize:11}}>{meta.label}{r.date?` · ${fmt(r.date)}`:''}</div>
                        </div>
                        <div style={{color:r.status==='unpaid'?C.red:C.gold,fontSize:14,fontWeight:600,flexShrink:0}}>
                          {r.amount!=null ? fmtMoney(r.amount) : '—'}
                        </div>
                        <span aria-hidden="true" style={{color:C.muted,fontSize:11,transition:'transform 0.18s',transform:open?'rotate(0deg)':'rotate(-90deg)',display:'inline-block',flexShrink:0}}>▾</span>
                      </div>
                      {open && (
                        <div style={{padding:'0 14px 12px 44px',borderTop:`1px solid ${C.border}`}}>
                          <div style={{display:'flex',flexDirection:'column',gap:6,paddingTop:10}}>
                            <div style={{display:'flex',justifyContent:'space-between',fontSize:12}}>
                              <span style={{color:C.muted}}>Status</span>
                              <span style={{color:r.status==='unpaid'?C.red:C.green,fontWeight:500}}>{r.status==='unpaid'?'Outstanding':'Paid'}</span>
                            </div>
                            {r.paidVia && (
                              <div style={{display:'flex',justifyContent:'space-between',fontSize:12}}>
                                <span style={{color:C.muted}}>Method</span>
                                <span style={{color:C.text}}>{PAY_VIA[r.paidVia]||r.paidVia}</span>
                              </div>
                            )}
                            {r.paidDate && (
                              <div style={{display:'flex',justifyContent:'space-between',fontSize:12}}>
                                <span style={{color:C.muted}}>Paid on</span>
                                <span style={{color:C.text}}>{fmt(r.paidDate)}</span>
                              </div>
                            )}
                            {r.classId && (
                              <div onClick={()=>nav('class_detail',{classId:r.classId})}
                                style={{color:C.blue,fontSize:12,cursor:'pointer',marginTop:2}}>
                                Open session →
                              </div>
                            )}
                            {r.packageId && (
                              <div onClick={()=>{ setTab('packages'); }}
                                style={{color:C.blue,fontSize:12,cursor:'pointer',marginTop:2}}>
                                View package →
                              </div>
                            )}
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            ) : <Empty text="No payments recorded yet" />}
          </>}
          {tab==='practice'&&<>
            {pPractice.length ? (() => {
              // Summary strip: total sessions + a gentle streak-ish signal (the
              // whole point of the practice is regular return, so surface that).
              const total = pPractice.length;
              const last = pPractice[0];
              const EFFORT = {easy:'Took it easy', steady:'Steady', hard:'Worked hard'};
              const fmtDT = (iso) => { try { const d=new Date(iso);
                return d.toLocaleDateString('en-GB',{day:'numeric',month:'short',year:'numeric'})
                  + ' · ' + d.toLocaleTimeString('en-GB',{hour:'2-digit',minute:'2-digit'}); }
                catch(e){ return iso; } };
              return <>
                <div style={{display:'flex',gap:10,marginBottom:16,flexWrap:'wrap'}}>
                  <div style={{flex:1,minWidth:120,background:C.card,border:`1px solid ${C.border}`,borderRadius:8,padding:'10px 14px'}}>
                    <div style={{color:C.muted,fontSize:10,letterSpacing:'0.4px',marginBottom:3}}>PRACTICES LOGGED</div>
                    <div style={{color:C.green,fontSize:18,fontWeight:600}}>{total}</div>
                  </div>
                  <div style={{flex:1,minWidth:120,background:C.card,border:`1px solid ${C.border}`,borderRadius:8,padding:'10px 14px'}}>
                    <div style={{color:C.muted,fontSize:10,letterSpacing:'0.4px',marginBottom:3}}>MOST RECENT</div>
                    <div style={{color:C.text,fontSize:13,fontWeight:500}}>{last.loggedAt?fmtDT(last.loggedAt).split(' · ')[0]:'—'}</div>
                  </div>
                </div>
                <div style={pPractice.length>6 ? {maxHeight:600,overflowY:'auto',paddingRight:4} : undefined}>
                  {pPractice.map(pl => {
                    const tibs = pl.tibetans && pl.tibetans.length ? pl.tibetans : null;
                    return (
                      <div key={pl.id} style={{background:C.card,border:`1px solid ${C.border}`,borderRadius:8,marginBottom:8,padding:'12px 14px'}}>
                        <div style={{display:'flex',alignItems:'center',justifyContent:'space-between',gap:10,marginBottom:tibs||pl.qualityNote?10:0,flexWrap:'wrap'}}>
                          <div style={{color:C.text,fontSize:13,fontWeight:500}}>
                            🧘 {pl.loggedAt?fmtDT(pl.loggedAt):'Practice'}
                          </div>
                          <div style={{display:'flex',gap:6,alignItems:'center',flexWrap:'wrap'}}>
                            {pl.effort && <span style={{fontSize:10,color:C.muted,background:C.bg,border:`1px solid ${C.border}`,borderRadius:20,padding:'2px 9px'}}>{EFFORT[pl.effort]||pl.effort}</span>}
                            {pl.longHolds && <span style={{fontSize:10,color:C.gold,background:C.gold+'18',border:`1px solid ${C.gold}55`,borderRadius:20,padding:'2px 9px'}}>Long holds</span>}
                            {pl.qualityRating!=null && <span style={{fontSize:11,color:C.gold}}>{'✦'.repeat(pl.qualityRating)}<span style={{color:C.border}}>{'✦'.repeat(Math.max(0,5-pl.qualityRating))}</span></span>}
                          </div>
                        </div>
                        {tibs && (
                          <div style={{display:'flex',flexDirection:'column',gap:5,marginBottom:pl.qualityNote?10:0}}>
                            {tibs.map(t => (
                              <div key={t.t} style={{display:'flex',alignItems:'baseline',gap:10,fontSize:12}}>
                                <span style={{color:C.gold,fontWeight:600,flexShrink:0,width:24}}>T{t.t}</span>
                                <span style={{color:C.text,flexShrink:0,width:52,fontStyle:t.approx?'italic':'normal'}}>
                                  {t.reps!=null ? (t.approx?'~':'')+t.reps : '—'}
                                </span>
                                {t.note && <span style={{color:C.muted}}>{t.note}</span>}
                              </div>
                            ))}
                          </div>
                        )}
                        {pl.qualityNote && (
                          <div style={{color:C.muted,fontSize:12,fontStyle:'italic',paddingTop:tibs?10:0,borderTop:tibs?`1px solid ${C.border}`:'none',lineHeight:1.5}}>
                            "{pl.qualityNote}"
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </>;
            })() : <Empty text="No practices logged yet" />}
          </>}
        </div>
      </div>
      {householdModal && (() => {
        // create mode → pass household=null (modal shows its create form).
        // manage mode → resolve the specific household + its roster.
        const isCreate = householdModal.mode === 'create';
        const targetHousehold = isCreate ? null : (households||[]).find(h => h.id === householdModal.householdId) || null;
        const targetRoster = targetHousehold
          ? (householdMembers||[]).filter(m=>m.householdId===targetHousehold.id)
              .map(m=>({membership:m, person:(people||[]).find(p=>p.id===m.personId)}))
              .filter(x=>x.person).sort((a,b)=>a.person.name.localeCompare(b.person.name))
          : [];
        return (
          <HouseholdModal
            person={person}
            household={targetHousehold}
            roster={targetRoster}
            allPeople={people}
            households={households}
            householdMembers={householdMembers}
            orgs={orgs}
            onClose={()=>setHouseholdModal(null)}
            onCreateHousehold={onCreateHousehold}
            onRenameHousehold={onRenameHousehold}
            onSetHouseholdParent={onSetHouseholdParent}
            onDeleteHousehold={onDeleteHousehold}
            onAddHouseholdMember={onAddHouseholdMember}
            onCreatePersonForHousehold={onCreatePersonForHousehold}
            onUpdateMemberRelationship={onUpdateMemberRelationship}
            onRemoveHouseholdMember={onRemoveHouseholdMember}
            nav={nav}
          />
        );
      })()}
    </div>
    {replyCtx && (
      <SendEmailModal
        person={person}
        org={org}
        people={people}
        templates={emailTemplates}
        onSaveAsTemplate={onSaveAsTemplate}
        onSend={onSendEmail}
        initialSubject={replyCtx.initialSubject}
        initialBody={replyCtx.initialBody || ''}
        initialRecipients={replyCtx.recipients || null}
        forwardBlank={replyCtx.forwardBlank || false}
        threadId={replyCtx.threadId}
        inReplyTo={replyCtx.inReplyTo}
        draftKey={replyCtx.draftKey}
        nav={nav}
        onSetPrimaryEmail={onSetPrimaryEmail}
        onClose={()=>setReplyCtx(null)}
      />
    )}
    {composeOpen && (
      <SendEmailModal
        person={person}
        org={org}
        people={people}
        templates={emailTemplates}
        onSaveAsTemplate={onSaveAsTemplate}
        onSend={onSendEmail}
        draftKey={`felt.compose.draft.${person.id}`}
        nav={nav}
        onSetPrimaryEmail={onSetPrimaryEmail}
        onClose={()=>setComposeOpen(false)}
      />
    )}
    </>
  );
}

// ─── CLASSES LIST / DETAIL ────────────────────────────────────────────────────

export function ClassDetail({ cls, org, people, attendance, notes, series, forms, readings = [], packages, nav, backInfo, onToggle, onAddNote, onAddToRegister, onEdit, onToggleImportant, onClearAction, onReopenNote, onDeleteNote, onUpdateActionDate, onUpdateClass, onSetPayment, onDeleteClass, onRemoveFromRegister }) {
  const isMobile = useIsMobile();  const [expanded, setExpanded] = useState(null); // { type:'note'|'payment', personId }
  // Privacy mode for in-class teaching: by default we hide rates and payment amounts so
  // a client glancing at the screen doesn't see what we charge. Toggle in the header.
  const [showMoney, setShowMoney] = useLocalStorage('fbc.classDetail.showMoney', false);
  const reg = attendance.filter(a=>a.classId===cls.id).map(a=>({...a,person:people.find(p=>p.id===a.personId)})).filter(a=>a.person);
  const ser = series.find(s=>s.id===cls.seriesId);
  const kindKey = classKindKey(cls, org);
  const isOrgBilled = cls.paymentModel === 'org';
  const tracksPayment = cls.paymentModel === 'per_person' || cls.paymentModel === 'private';
  const canDelete = reg.length === 0 || cls.paymentModel === 'private';
  const isWorkshop = cls.kind === 'workshop';
  // Share: native share sheet on mobile (WhatsApp / text / email); clipboard
  // copy on desktop, where the OS share sheet is more hindrance than help.
  const [shareMsg, setShareMsg] = useState('');
  const flashShare = (msg) => { setShareMsg(msg); setTimeout(() => setShareMsg(''), 1800); };
  const shareWorkshop = async () => {
    const text = workshopShareText(cls);
    if (isMobile && typeof navigator !== 'undefined' && navigator.share) {
      try { await navigator.share({ title: cls.name, text }); return; }
      catch (e) { if (e && e.name === 'AbortError') return; /* else fall through to copy */ }
    }
    try { await navigator.clipboard.writeText(text); flashShare('Copied ✓'); }
    catch { flashShare('Copy failed'); }
  };
  // Private sessions are 1:1 by definition — if they need deleting, the attendance
  // row goes with them. Other class types still require an empty register so we
  // don't accidentally drop the attendance history of multiple people.

  // Payment summary for non-org classes — counts paid/package regardless of attendance
  // (no-shows still owe / still consumed credit)
  const paymentSummary = useMemo(()=>{
    if(!tracksPayment) return null;
    let unpaid=0, paid=0, viaPackage=0, totalCash=0, totalPkgValue=0;
    reg.forEach(r => {
      const st = r.paymentStatus;
      if(st === 'paid') {
        paid++;
        totalCash += (r.paidAmount || 0);
      } else if(st === 'package') {
        viaPackage++;
        const pk = packages.find(p => p.id === r.packageId);
        if(pk) totalPkgValue += packagePerSessionValue(pk, attendance);
      } else {
        unpaid++;
      }
    });
    return { unpaid, paid, viaPackage, totalCash, totalPkgValue, totalRevenue: totalCash + totalPkgValue };
  }, [reg, tracksPayment, packages, attendance]);

  return (
    <div style={{padding: isMobile ? '12px 12px 24px' : '32px 36px',maxWidth:920}}>
      <PageHead back={backInfo?.label} onBack={backInfo?.onBack} action={<>
        <Btn variant="secondary" small onClick={()=>setShowMoney(v=>!v)} title={showMoney?'Hide payment info':'Show payment info'}>{showMoney?'Hide £':'Show £'}</Btn>
        {isWorkshop && <Btn variant="secondary" small={isMobile} onClick={shareWorkshop} title="Share workshop details">{shareMsg || (isMobile ? 'Share' : 'Copy details')}</Btn>}
        <Btn variant="secondary" small={isMobile} onClick={onEdit}>Edit</Btn>
      </>}>{cls.name}</PageHead>
      <div style={{display:'flex',gap:10,marginBottom:14,flexWrap:'wrap',alignItems:'center'}}>
        <KindBadge kindKey={kindKey} />
        <div style={{background:C.card,border:`1px solid ${C.border}`,borderRadius:6,padding:'7px 14px',color:C.text,fontSize:13}}>
          {fmt(cls.date)}{fmtTime(cls.time) ? ` · ${fmtTime(cls.time)}` : ''}{cls.duration ? ` · ${cls.duration}min` : ''}
        </div>
        <div style={{background:C.card,border:`1px solid ${C.border}`,borderRadius:6,padding:'7px 14px',color:C.text,fontSize:13}}>{cls.location}</div>
        {org&&<div onClick={()=>nav('org_detail',{orgId:org.id})} style={{background:C.card,border:`1px solid ${C.border}`,borderRadius:6,padding:'7px 14px',color:C.blue,fontSize:13,cursor:'pointer'}}>{org.name}</div>}
        {ser&&<div style={{background:C.surf,border:`1px solid ${C.border}`,borderRadius:6,padding:'7px 14px',color:C.muted,fontSize:13}}>↻ {RECURRENCE[ser.recurrence]} series</div>}
        {showMoney && cls.rate>0 && <div style={{background:C.card,border:`1px solid ${C.border}`,borderRadius:6,padding:'7px 14px',color:C.gold,fontSize:13}}>{fmtMoney(cls.rate)}{isOrgBilled?'/session':' drop-in'}</div>}
      </div>

      {isWorkshop && (cls.publicBlurb || cls.bookingUrl || cls.priceLabel) && (
        <div style={{background:C.card,border:`1px solid ${KIND_META.workshop.color}44`,borderLeft:`3px solid ${KIND_META.workshop.color}`,borderRadius:6,padding:'12px 16px',marginBottom:20}}>
          {cls.priceLabel && <div style={{color:KIND_META.workshop.color,fontSize:13,marginBottom:cls.publicBlurb||cls.bookingUrl?8:0}}>{cls.priceLabel}</div>}
          {cls.publicBlurb && <div style={{color:C.text,fontSize:13,lineHeight:1.55,whiteSpace:'pre-wrap',marginBottom:cls.bookingUrl?8:0}}>{cls.publicBlurb}</div>}
          {cls.bookingUrl && <a href={cls.bookingUrl} target="_blank" rel="noopener noreferrer" style={{color:C.blue,fontSize:12,wordBreak:'break-all'}}>Booking link ↗</a>}
        </div>
      )}

      {showMoney && paymentSummary && (paymentSummary.paid + paymentSummary.viaPackage + paymentSummary.unpaid > 0) && (
        <div style={{display:'flex',gap:8,marginBottom:24,flexWrap:'wrap',alignItems:'center'}}>
          {paymentSummary.paid>0 && (
            <div style={{background:'#132413',border:`1px solid ${C.green}55`,color:C.green,fontSize:12,padding:'4px 11px',borderRadius:6}}>
              {paymentSummary.paid} paid · {fmtMoney(paymentSummary.totalCash)}
            </div>
          )}
          {paymentSummary.viaPackage>0 && (
            <div style={{background:'#1a1428',border:`1px solid ${C.purple}55`,color:C.purple,fontSize:12,padding:'4px 11px',borderRadius:6}}
              title={`Pro-rated package value: ${fmtMoney(paymentSummary.totalPkgValue)}`}>
              {paymentSummary.viaPackage} via package · {fmtMoney(paymentSummary.totalPkgValue)}
            </div>
          )}
          {paymentSummary.unpaid>0 && (
            <div style={{background:'#2a1313',border:`1px solid ${C.red}55`,color:C.red,fontSize:12,padding:'4px 11px',borderRadius:6}}>
              {paymentSummary.unpaid} unpaid
            </div>
          )}
          {paymentSummary.totalRevenue>0 && (
            <div style={{marginLeft:'auto',background:C.goldBg,border:`1px solid ${C.gold}66`,color:C.gold,fontSize:13,fontWeight:600,padding:'4px 13px',borderRadius:6,letterSpacing:'0.3px'}}>
              Revenue: {fmtMoney(paymentSummary.totalRevenue)}
            </div>
          )}
        </div>
      )}

      <ClassLog cls={cls} forms={forms} readings={readings} onUpdateClass={onUpdateClass} nav={nav} />

      <div style={{display:'flex',justifyContent:'space-between',alignItems:'center',marginBottom:16}}>
        <div style={{fontFamily:"'Cormorant Garamond',serif",fontSize:21,color:C.text,fontWeight:600}}>Register <span style={{color:C.muted,fontSize:16,fontWeight:400}}>({reg.filter(r=>r.attended).length}/{reg.length} attended)</span></div>
        <Btn small onClick={onAddToRegister}>+ Add to Register</Btn>
      </div>
      {reg.length?<div style={{border:`1px solid ${C.border}`,borderRadius:8,overflow:'hidden'}}>
        {reg.map((r) => {
          const { person, attended, personId, id: attId } = r;
          const pn = notes.filter(n=>n.personId===personId&&n.classId===cls.id);
          const hasImp = pn.some(n=>n.important);
          const noteOpen = expanded?.type==='note' && expanded?.personId===personId;
          const payOpen  = expanded?.type==='payment' && expanded?.personId===personId;
          const status = r.paymentStatus || (tracksPayment ? 'unpaid' : null);          return (
            <div key={personId}>
              <Row>
                <Avatar name={person.name} size={34} role={primaryRole(person)} />
                <div style={{flex:1,cursor:'pointer',minWidth:0}} onClick={()=>nav('person_detail',{personId})}>
                  <div style={{color:C.text,fontSize:14}}>{person.name}</div>
                  <div style={{display:'flex',gap:4,marginTop:3,flexWrap:'wrap',alignItems:'center'}}>{person.roles.map(role=><RoleBadge key={role} role={role} />)}{hasImp&&<span style={{color:C.gold,fontSize:10,fontWeight:700,letterSpacing:'0.5px',marginLeft:4}}>⚑ IMPORTANT NOTE</span>}</div>
                </div>
                <div style={{display:'flex',alignItems:'center',gap:9,flexWrap:'wrap',justifyContent:'flex-end'}}>
                  {tracksPayment && showMoney && (
                    <button
                      onClick={()=>setExpanded(payOpen?null:{type:'payment',personId})}
                      title="Set payment"
                      style={{
                        background: PAYMENT_STATUS[status].bg,
                        border:`1px solid ${PAYMENT_STATUS[status].color}${payOpen?'':'55'}`,
                        color: PAYMENT_STATUS[status].color,
                        cursor:'pointer', borderRadius:4, fontSize:11, padding:'3px 9px', fontFamily:"'Jost',sans-serif", fontWeight:600, letterSpacing:'0.4px',
                        display:'inline-flex', alignItems:'center', gap:5,
                      }}>
                      <span>{PAYMENT_STATUS[status].icon}</span>
                      {status==='paid' && r.paidAmount ? `Paid · ${fmtMoney(r.paidAmount)}` : PAYMENT_STATUS[status].label}
                    </button>
                  )}
                  <button onClick={()=>setExpanded(noteOpen?null:{type:'note',personId})} style={{background:'none',border:`1px solid ${noteOpen||pn.length?C.gold:C.border}`,color:noteOpen||pn.length?C.gold:C.muted,cursor:'pointer',fontSize:12,padding:'4px 10px',borderRadius:4,fontFamily:"'Jost',sans-serif"}}>{pn.length?`${pn.length} note${pn.length>1?'s':''}`:'+ note'}</button>
                  <button onClick={()=>onToggle(cls.id,personId)} style={{background:attended?'#122412':'#2a1313',border:`1px solid ${attended?C.green:C.red}55`,color:attended?C.green:C.red,cursor:'pointer',borderRadius:4,fontSize:12,padding:'4px 12px',fontFamily:"'Jost',sans-serif",fontWeight:500}}>{attended?'✓ Attended':'✗ Absent'}</button>
                  {showMoney && onRemoveFromRegister && (
                    <ConfirmBtn idleLabel="Remove" armedLabel="Yes, remove"
                      title="Remove from register — clears this class from their history. The class itself is kept."
                      onConfirm={()=>{ setExpanded(null); onRemoveFromRegister(attId); }} />
                  )}
                </div>
              </Row>
              {noteOpen&&(<div style={{background:C.surf,borderTop:`1px solid ${C.border}`,padding:'16px 20px 16px 68px'}}>{pn.map(n=><NoteCard key={n.id} note={n} onToggleImportant={onToggleImportant} onClearAction={onClearAction} onReopenNote={onReopenNote} onUpdateActionDate={onUpdateActionDate} onDelete={onDeleteNote} />)}<NoteForm personId={personId} classId={cls.id} onSave={n=>{onAddNote(n);}} onCancel={()=>setExpanded(null)} /></div>)}
              {payOpen&&(
                <PaymentEditor
                  attendance={r}
                  cls={cls}
                  packages={packages}
                  allAttendance={attendance}
                  onSave={(patch)=>{ onSetPayment(attId, patch); setExpanded(null); }}
                  onCancel={()=>setExpanded(null)} />
              )}
            </div>
          );
        })}
      </div>:<Empty text="Nobody on the register yet." action="Add people →" onAction={onAddToRegister} />}

      {showMoney && canDelete && onDeleteClass && (
        <div style={{marginTop:32,paddingTop:18,borderTop:`1px solid ${C.border}`,display:'flex',alignItems:'center',gap:12,flexWrap:'wrap'}}>
          <div style={{color:C.muted,fontSize:12,flex:1,minWidth:200}}>
            {reg.length === 0
              ? 'This session has no register entries — safe to remove if it was created in error.'
              : `Deleting this private session will also remove the booking${reg.length>1?'s':''} and any linked payment record.`}
          </div>
          <ConfirmBtn idleLabel="Delete session" armedLabel="Yes, delete"
            onConfirm={()=>onDeleteClass(cls.id)} />
        </div>
      )}
    </div>
  );
}

// ─── WEEK VIEW ────────────────────────────────────────────────────────────────
// Sunday-Saturday timetable. Classes with a time get positioned in the grid by
// their time-of-day; classes without a time appear in a stacked "all-day" row
// at the top of each column. Action-by notes for the week appear underneath.

export function PaymentEditor({ attendance: a, cls, packages, allAttendance, onSave, onCancel }) {
  const compatibleModels = (pk) => PKG_COMPATIBILITY[pk.type] || [];
  const personPkgs = packages.filter(pk => 
      pk.personId === a.personId &&
      compatibleModels(pk).includes(cls.paymentModel)
    )
    .map(pk => ({ pk, remaining: packageRemaining(pk, allAttendance) }))
    // include the currently-linked package even if it would otherwise be 0
    .filter(({pk, remaining}) => remaining > 0 || pk.id === a.packageId);

  // Note for incompatible packages the person owns
  const incompatibleCount = packages.filter(pk =>
    pk.personId === a.personId && !compatibleModels(pk).includes(cls.paymentModel)
  ).length;

  const [mode, setMode] = useState(a.paymentStatus || 'unpaid');
  const [amount, setAmount] = useState(a.paidAmount ?? cls.rate ?? '');
  const [packageId, setPackageId] = useState(a.packageId || personPkgs[0]?.pk.id || '');
  // Method + date of payment. Date defaults to the class date (drop-ins are
  // usually paid on the day); both are editable before saving.
  const [paidVia, setPaidVia] = useState(a.paidVia || 'cash');
  const [paidDate, setPaidDate] = useState(a.paidDate || cls.date || today());

  const handleSave = () => {
    if(mode === 'paid') {
      const amt = parseFloat(amount);
      onSave({ paymentStatus:'paid', paidAmount: isNaN(amt) ? 0 : amt, paidVia, paidDate: paidDate || null });
    } else if(mode === 'package') {
      if(!packageId) return;
      onSave({ paymentStatus:'package', packageId });
    } else {
      onSave({ paymentStatus:'unpaid' });
    }
  };

  const radio = (val, label, disabled) => (
    <label style={{display:'flex',alignItems:'center',gap:7,cursor:disabled?'not-allowed':'pointer',color:disabled?C.muted:mode===val?C.gold:C.text,fontSize:13,opacity:disabled?0.5:1}}>
      <input type="radio" disabled={disabled} checked={mode===val} onChange={()=>setMode(val)} style={{accentColor:C.gold}} />
      {label}
    </label>
  );

  return (
    <div style={{background:C.surf,borderTop:`1px solid ${C.border}`,padding:'14px 20px 16px 68px'}}>
      <div style={{color:C.muted,fontSize:10,letterSpacing:'0.5px',marginBottom:10}}>HOW IS THIS SESSION PAID?</div>
      <div style={{display:'flex',flexDirection:'column',gap:9,marginBottom:14}}>
        <div style={{display:'flex',alignItems:'center',gap:14,flexWrap:'wrap'}}>
          {radio('paid','Drop-in')}
          {mode==='paid' && (
            <div style={{display:'flex',alignItems:'center',gap:6}}>
              <span style={{color:C.muted,fontSize:13}}>£</span>
              <input type="number" value={amount} onChange={e=>setAmount(e.target.value)} placeholder="0"
                style={{width:80,background:C.card,border:`1px solid ${C.border}`,borderRadius:4,color:C.text,fontSize:13,padding:'4px 8px',fontFamily:"'Jost',sans-serif",outline:'none'}} />
            </div>
          )}
        </div>
        {mode==='paid' && (
          <div style={{display:'flex',alignItems:'center',gap:14,flexWrap:'wrap',paddingLeft:23}}>
            <div style={{display:'flex',alignItems:'center',gap:6}}>
              <span style={{color:C.muted,fontSize:11,letterSpacing:'0.4px'}}>VIA</span>
              <select value={paidVia} onChange={e=>setPaidVia(e.target.value)}
                style={{background:C.card,border:`1px solid ${C.border}`,borderRadius:4,color:C.text,fontSize:13,padding:'4px 8px',fontFamily:"'Jost',sans-serif",outline:'none'}}>
                {Object.entries(PAY_VIA).map(([v,l])=><option key={v} value={v}>{l}</option>)}
              </select>
            </div>
            <div style={{display:'flex',alignItems:'center',gap:6}}>
              <span style={{color:C.muted,fontSize:11,letterSpacing:'0.4px'}}>ON</span>
              <input type="date" value={paidDate} onChange={e=>setPaidDate(e.target.value)}
                style={{background:C.card,border:`1px solid ${C.border}`,borderRadius:4,color:C.text,fontSize:13,padding:'3px 8px',fontFamily:"'Jost',sans-serif",outline:'none',colorScheme:'dark'}} />
            </div>
          </div>
        )}
        <div style={{display:'flex',alignItems:'center',gap:14,flexWrap:'wrap'}}>
          {radio('package','Use package', personPkgs.length===0)}
          {mode==='package' && personPkgs.length>0 && (
            <select value={packageId} onChange={e=>setPackageId(e.target.value)}
              style={{background:C.card,border:`1px solid ${C.border}`,borderRadius:4,color:C.text,fontSize:13,padding:'4px 8px',fontFamily:"'Jost',sans-serif",outline:'none',minWidth:240}}>
              {personPkgs.map(({pk,remaining}) => (
                <option key={pk.id} value={pk.id}>
                  {pk.name} — {remaining===Infinity ? 'unlimited' : `${remaining} of ${pk.totalSessions} left`}
                </option>
              ))}
            </select>
          )}
          {personPkgs.length===0 && (
            <span style={{color:C.muted,fontSize:12,fontStyle:'italic'}}>
              {incompatibleCount > 0
                ? `No compatible packages (${incompatibleCount} owned but for a different class type)`
                : 'No active packages for this person'}
            </span>
          )}
        </div>
        {radio('unpaid','Unpaid (still owes)')}
      </div>
      <div style={{display:'flex',justifyContent:'flex-end',gap:8}}>
        <Btn variant="ghost" small onClick={onCancel}>Cancel</Btn>
        <Btn small onClick={handleSave}>Save</Btn>
      </div>
    </div>
  );
}

// ─── CLASS LOG (forms worked + reflection) ────────────────────────────────────


