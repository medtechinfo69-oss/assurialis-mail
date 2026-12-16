'use client';

import Link from 'next/link';
import { ChangeEvent, DragEvent, useEffect, useMemo, useRef, useState } from 'react';
import { upload } from '@vercel/blob/client';
import {
  AlertCircle, ArrowLeft, ArrowRight, Check, CheckCircle2, ChevronDown, CircleHelp, CloudUpload,
  Download, FileSpreadsheet, FileUp, Info, LoaderCircle, LockKeyhole, RefreshCw, ShieldCheck,
  Tag, X,
} from 'lucide-react';
import { toast } from 'sonner';
import { autoDetectColumnMap, parseSpreadsheetRows, type ColumnMap } from '@/lib/import/parse';
import { encryptFileForUpload } from '@/lib/import/client-encryption';
import type { ContactListView } from '@/types/contact';

type Step = 'choose' | 'mapping' | 'uploading' | 'processing' | 'finished';
type ImportJobView = {
  id: string; originalName: string; status: string; totalRows: number; processedRows: number; totalChunks: number;
  importedCount: number; duplicateCount: number; invalidCount: number; skippedCount: number; flaggedCount: number;
  progress: number; errorMessage?: string | null; createdAt?: string; completedAt?: string | null;
};

const MAX_FILE_BYTES = 50 * 1024 * 1024;

export function ImportWizard() {
  const [step, setStep] = useState<Step>('choose');
  const [file, setFile] = useState<File | null>(null);
  const [rows, setRows] = useState<unknown[][]>([]);
  const [mapping, setMapping] = useState<ColumnMap>({ email: 2, nom: 0, prenom: 1, hasHeader: true });
  const [consentSource, setConsentSource] = useState('');
  const [consentAt, setConsentAt] = useState('');
  const [tagText, setTagText] = useState('');
  const [lists, setLists] = useState<ContactListView[]>([]);
  const [listId, setListId] = useState('');
  const [dragOver, setDragOver] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [job, setJob] = useState<ImportJobView | null>(null);
  const [parseError, setParseError] = useState('');
  const [isCancelling, setIsCancelling] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => { fetch('/api/contact-lists').then((res) => res.ok ? res.json() : null).then((data) => { if (data?.lists) setLists(data.lists); }).catch(() => {}); }, []);
  useEffect(() => {
    if (!job?.id || !['QUEUED', 'PREPARING', 'PROCESSING'].includes(job.status)) return;
    let stopped = false;
    const poll = async () => {
      try {
        const response = await fetch(`/api/imports/${job.id}`, { cache: 'no-store' });
        const data = await response.json();
        if (response.ok && !stopped) {
          setJob(data.job);
          if (['COMPLETED', 'FAILED', 'CANCELLED'].includes(data.job.status)) setStep('finished');
        }
      } catch { /* transient polling issue; keep the current progress visible */ }
    };
    void poll();
    const timer = window.setInterval(poll, 1800);
    return () => { stopped = true; window.clearInterval(timer); };
  }, [job?.id, job?.status]);

  const dataStart = mapping.hasHeader ? 1 : 0;
  const headers = useMemo(() => {
    const first = rows[0] ?? [];
    return first.map((value, index) => mapping.hasHeader ? String(value ?? '').trim() || `Colonne ${index + 1}` : `Colonne ${index + 1}`);
  }, [rows, mapping.hasHeader]);
  const previewRows = rows.slice(dataStart, dataStart + 20);
  const estimatedRows = Math.max(0, rows.length - dataStart);
  async function processFile(candidate: File) {
    setParseError('');
    if (!/\.(csv|xlsx)$/i.test(candidate.name)) { setParseError('Choisissez un fichier au format .csv ou .xlsx.'); return; }
    if (candidate.size > MAX_FILE_BYTES) { setParseError('Le fichier dépasse la limite de 50 Mo.'); return; }
    if (!candidate.size) { setParseError('Le fichier est vide.'); return; }
    try {
      const parsedRows = parseSpreadsheetRows(await candidate.arrayBuffer(), candidate.name);
      if (!parsedRows.length) { setParseError('Aucune ligne n’a été trouvée dans ce fichier.'); return; }
      const auto = autoDetectColumnMap(parsedRows[0] ?? []);
      setFile(candidate);
      setRows(parsedRows);
      setMapping({ email: auto.email ?? 2, nom: auto.nom ?? 0, prenom: auto.prenom ?? 1, hasHeader: auto.hasHeader ?? true });
      setStep('mapping');
    } catch (error) {
      setParseError(error instanceof Error ? error.message : 'Impossible de lire le fichier.');
    }
  }

  function onFileChange(event: ChangeEvent<HTMLInputElement>) {
    const candidate = event.target.files?.[0];
    if (candidate) void processFile(candidate);
  }
  function onDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault(); setDragOver(false);
    const candidate = event.dataTransfer.files?.[0]; if (candidate) void processFile(candidate);
  }
  function resetFile() { setFile(null); setRows([]); setStep('choose'); setParseError(''); if (inputRef.current) inputRef.current.value = ''; }

  async function startImport() {
    if (!file) return;
    if (mapping.email === mapping.nom || mapping.email === mapping.prenom || mapping.nom === mapping.prenom) {
      toast.error('Chaque champ doit pointer vers une colonne différente.'); return;
    }
    if (!consentSource.trim() || !consentAt) {
      toast.error('Renseignez la source et la date réelles du consentement avant l’import.'); return;
    }
    setStep('uploading'); setUploadProgress(1);
    try {
      const encrypted = await encryptFileForUpload(file);
      const pathname = `imports/${crypto.randomUUID()}.enc`;
      const modeRes = await fetch('/api/imports/upload', { cache: 'no-store' });
      const modeData = await modeRes.json().catch(() => ({})) as { mode?: string; partBytes?: number };

      let uploadedPath = pathname;
      if (modeData.mode === 'vercel-blob') {
        const blob = await upload(pathname, encrypted.blob, {
          access: 'public',
          handleUploadUrl: '/api/imports/upload',
          contentType: 'application/octet-stream',
          multipart: encrypted.blob.size > 5 * 1024 * 1024,
          onUploadProgress: (event) => setUploadProgress(Math.max(1, Math.min(99, event.percentage))),
        });
        uploadedPath = blob.pathname;
      } else {
        const partBytes = modeData.partBytes && modeData.partBytes > 0 ? modeData.partBytes : 2 * 1024 * 1024;
        const totalParts = Math.max(1, Math.ceil(encrypted.blob.size / partBytes));
        for (let partIndex = 0; partIndex < totalParts; partIndex += 1) {
          const slice = encrypted.blob.slice(partIndex * partBytes, Math.min(encrypted.blob.size, (partIndex + 1) * partBytes));
          const form = new FormData();
          form.append('path', pathname);
          form.append('partIndex', String(partIndex));
          form.append('totalParts', String(totalParts));
          form.append('chunk', slice, `part-${partIndex}.enc`);
          const upRes = await fetch('/api/imports/upload', { method: 'POST', body: form });
          const upData = await upRes.json().catch(() => ({})) as { error?: string };
          if (!upRes.ok) throw new Error(upData.error ?? 'Échec du téléversement du fragment chiffré.');
          setUploadProgress(Math.max(1, Math.min(99, Math.round(((partIndex + 1) / totalParts) * 100))));
        }
      }
      setUploadProgress(100);
      const response = await fetch('/api/imports', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          sourcePath: uploadedPath,
          originalName: file.name,
          fileKey: encrypted.keyBase64,
          sourceIv: encrypted.ivBase64,
          columnMap: mapping,
          consentSource: consentSource || 'Import de fichier',
          consentAt: consentAt ? new Date(`${consentAt}T12:00:00.000Z`).toISOString() : undefined,
          tagNames: tagText.split(',').map((tag) => tag.trim()).filter(Boolean),
          listId: listId || null,
        }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error ?? 'Impossible de démarrer l’import.');
      setJob({ id: data.job.id, originalName: data.job.originalName, status: data.job.status, totalRows: 0, processedRows: 0, totalChunks: 0, importedCount: 0, duplicateCount: 0, invalidCount: 0, skippedCount: 0, flaggedCount: 0, progress: 0 });
      setStep('processing');
    } catch (error) {
      setStep('mapping');
      toast.error('Téléversement impossible', { description: error instanceof Error ? error.message : 'Réessayez dans quelques instants.' });
    }
  }

  async function cancelImport() {
    if (!job) return;
    setIsCancelling(true);
    const response = await fetch(`/api/imports/${job.id}`, { method: 'DELETE' });
    const data = await response.json().catch(() => ({}));
    setIsCancelling(false);
    if (!response.ok) { toast.error(data.error ?? 'Impossible d’annuler cet import.'); return; }
    setJob({ ...job, status: 'CANCELLED' }); setStep('finished'); toast.info('Import annulé');
  }

  const stepPercent = step === 'uploading' ? uploadProgress : job?.totalRows ? job.progress : job?.status === 'COMPLETED' ? 100 : 0;

  return <div className="import-layout">
    <div className="import-main-card card-surface">
      {step === 'choose' && <>
        <div className="import-step-header"><div className="import-step-icon"><CloudUpload size={22} /></div><div><span className="eyebrow text-teal">ÉTAPE 1 SUR 2</span><h2>Déposez votre fichier</h2><p>Nous lisons uniquement les colonnes e-mail, nom et prénom.</p></div></div>
        <div className={`upload-dropzone ${dragOver ? 'dropzone-active' : ''}`} onDragOver={(event) => { event.preventDefault(); setDragOver(true); }} onDragLeave={() => setDragOver(false)} onDrop={onDrop} onClick={() => inputRef.current?.click()} role="button" tabIndex={0} onKeyDown={(event) => { if (event.key === 'Enter' || event.key === ' ') inputRef.current?.click(); }}>
          <input ref={inputRef} type="file" accept=".csv,.xlsx" onChange={onFileChange} hidden />
          <div className="dropzone-icon"><FileUp size={24} /></div><strong>Glissez votre fichier ici</strong><span>ou <em>parcourez votre ordinateur</em></span><small>CSV ou Excel (.xlsx) · 50 Mo maximum · UTF-8 recommandé</small>
        </div>
        {parseError && <div className="inline-error"><AlertCircle size={16} />{parseError}</div>}
        <div className="import-callout"><div className="callout-icon"><Info size={16} /></div><div><strong>Un format simple, sans surprise</strong><p>Votre fichier doit contenir une ligne par personne et trois informations : nom, prénom et adresse e-mail. Vous pourrez associer les colonnes à l’étape suivante.</p><a href="/exemple-import.csv" download><Download size={14} /> Télécharger le modèle CSV</a></div></div>
        <div className="privacy-inline"><LockKeyhole size={15} /><span>Chiffrement AES-256-GCM avant téléversement · stockage temporaire supprimé après traitement.</span></div>
      </>}

      {step === 'mapping' && file && <>
        <div className="import-step-header"><div className="import-step-icon"><FileSpreadsheet size={22} /></div><div><span className="eyebrow text-teal">ÉTAPE 2 SUR 2</span><h2>Vérifiez vos colonnes</h2><p>Choisissez les champs à importer et contrôlez un aperçu de vos données.</p></div><button className="file-change-button" onClick={resetFile}><RefreshCw size={14} /> Changer de fichier</button></div>
        <div className="selected-file-strip"><span className="file-type-icon"><FileSpreadsheet size={18} /></span><div><strong>{file.name}</strong><small>{(file.size / 1024).toLocaleString('fr-FR', { maximumFractionDigits: 0 })} Ko · {estimatedRows.toLocaleString('fr-FR')} lignes détectées</small></div><span className="file-ready"><Check size={13} /> Prêt</span></div>
        <label className="checkbox-setting"><input type="checkbox" checked={mapping.hasHeader} onChange={(event) => setMapping({ ...mapping, hasHeader: event.target.checked })} /><span><strong>La première ligne contient les titres de colonnes</strong><small>Décochez cette option si votre fichier commence directement par un contact.</small></span></label>
        <div className="mapping-grid">
          <MappingSelect label="Adresse e-mail" value={mapping.email} headers={headers} onChange={(value) => setMapping({ ...mapping, email: value })} required />
          <MappingSelect label="Nom" value={mapping.nom} headers={headers} onChange={(value) => setMapping({ ...mapping, nom: value })} />
          <MappingSelect label="Prénom" value={mapping.prenom} headers={headers} onChange={(value) => setMapping({ ...mapping, prenom: value })} />
        </div>
        <div className="preview-table-heading"><div><strong>Aperçu du fichier</strong><span>20 premières lignes · {estimatedRows.toLocaleString('fr-FR')} au total</span></div><span className="preview-limit"><CheckCircle2 size={14} /> Colonnes sélectionnées</span></div>
        <div className="preview-table-wrap"><table className="preview-table"><thead><tr>{headers.map((header, index) => <th key={`${header}-${index}`}><span>{header}</span>{index === mapping.email && <em>E-mail</em>}{index === mapping.nom && <em>Nom</em>}{index === mapping.prenom && <em>Prénom</em>}</th>)}</tr></thead><tbody>{previewRows.map((row, rowIndex) => <tr key={rowIndex}>{headers.map((_, index) => <td key={index}>{String(row?.[index] ?? '') || <span className="empty-value">—</span>}</td>)}</tr>)}</tbody></table></div>
        <div className="import-optional-fields"><div className="optional-title"><Tag size={15} /><strong>Organisation & conformité</strong><span>tags/liste facultatifs · consentement requis</span></div><div className="optional-grid"><div className="form-field"><label htmlFor="import-tags">Ajouter des tags <small>séparés par des virgules</small></label><input id="import-tags" value={tagText} onChange={(event) => setTagText(event.target.value)} placeholder="Clients, Sousse, Auto" /></div><div className="form-field"><label htmlFor="import-list">Ajouter à une liste</label><select id="import-list" value={listId} onChange={(event) => setListId(event.target.value)}><option value="">Aucune liste</option>{lists.map((list) => <option key={list.id} value={list.id}>{list.name}</option>)}</select></div><div className="form-field"><label htmlFor="import-consent-source">Source du consentement <span className="required-star">*</span></label><input id="import-consent-source" required value={consentSource} onChange={(event) => setConsentSource(event.target.value)} placeholder="Formulaire web, contrat…" /></div><div className="form-field"><label htmlFor="import-consent-date">Date réelle du consentement <span className="required-star">*</span></label><input id="import-consent-date" type="date" required value={consentAt} onChange={(event) => setConsentAt(event.target.value)} /></div></div></div>
        <div className="import-consent-warning"><ShieldCheck size={16} /><span>Confirmez que vous êtes autorisé à contacter ces personnes. Les doublons, erreurs et adresses à vérifier seront signalés dans un rapport téléchargeable.</span></div>
        <div className="import-form-actions"><button className="button-secondary" onClick={() => setStep('choose')}><ArrowLeft size={15} /> Retour</button><button className="button-primary" onClick={() => void startImport()}><LockKeyhole size={15} /> Chiffrer et lancer l’import <ArrowRight size={16} /></button></div>
      </>}

      {(step === 'uploading' || step === 'processing') && <div className="import-progress-view"><div className="progress-orbit"><div className="orbit-line" /><span className="progress-orbit-icon">{step === 'uploading' ? <CloudUpload size={25} /> : <LoaderCircle size={26} className="spin" />}</span><span className="orbit-dot" /></div><span className="eyebrow text-teal">{step === 'uploading' ? 'TÉLÉVERSEMENT SÉCURISÉ' : 'IMPORT EN COURS'}</span><h2>{step === 'uploading' ? 'Chiffrement et téléversement…' : 'Nous traitons vos contacts.'}</h2><p>{step === 'uploading' ? 'Votre fichier est chiffré dans votre navigateur avant son envoi.' : job?.totalRows ? `${job.processedRows.toLocaleString('fr-FR')} sur ${job.totalRows.toLocaleString('fr-FR')} lignes contrôlées.` : 'Préparation de vos données et détection des doublons…'}</p><div className="import-progress-bar"><span className={step === 'processing' && !job?.totalRows ? 'progress-indeterminate' : ''} style={step === 'processing' && !job?.totalRows ? undefined : { width: `${stepPercent}%` }} /></div><div className="progress-meta"><span>{step === 'uploading' ? `${Math.round(uploadProgress)} % téléversé` : job?.totalRows ? `${job.progress} % traité` : 'Analyse en cours'}</span><span>{step === 'processing' && job?.totalChunks ? `Lot ${Math.min(Math.ceil(job.processedRows / 1000), job.totalChunks)} / ${job.totalChunks}` : 'Chiffrement AES-256'}</span></div>{job?.status === 'PROCESSING' && <div className="live-import-counts"><span><strong>{job.importedCount.toLocaleString('fr-FR')}</strong> importés</span><span><strong>{job.duplicateCount.toLocaleString('fr-FR')}</strong> doublons</span><span><strong>{job.invalidCount.toLocaleString('fr-FR')}</strong> invalides</span></div>}{job && <button className="cancel-import-button" onClick={() => void cancelImport()} disabled={isCancelling}>{isCancelling ? 'Annulation…' : 'Annuler l’import'}</button>}</div>}

      {step === 'finished' && job && <div className="import-finished-view">{job.status === 'COMPLETED' ? <div className="finished-icon finished-success"><Check size={27} /></div> : job.status === 'CANCELLED' ? <div className="finished-icon finished-muted"><X size={25} /></div> : <div className="finished-icon finished-error"><AlertCircle size={25} /></div>}<span className="eyebrow text-teal">{job.status === 'COMPLETED' ? 'IMPORT TERMINÉ' : job.status === 'CANCELLED' ? 'IMPORT ANNULÉ' : 'IMPORT INTERROMPU'}</span><h2>{job.status === 'COMPLETED' ? 'Votre base est à jour.' : job.status === 'CANCELLED' ? 'Import annulé.' : 'Une vérification est nécessaire.'}</h2><p>{job.status === 'COMPLETED' ? `${job.processedRows.toLocaleString('fr-FR')} lignes traitées dans ${job.totalChunks} lot(s).` : job.errorMessage ?? 'Vous pouvez corriger les problèmes et relancer l’import.'}</p><div className="import-result-grid"><Result label="Importés" value={job.importedCount} tint="green" /><Result label="Doublons" value={job.duplicateCount} tint="gold" /><Result label="Invalides" value={job.invalidCount} tint="red" /><Result label="Ignorés" value={job.skippedCount} tint="slate" /><Result label="À vérifier" value={job.flaggedCount} tint="teal" /></div><div className="report-explainer"><CircleHelp size={16} /><span>Les doublons, erreurs de format, lignes vides et adresses de rôle sont détaillés dans le rapport.</span></div><div className="import-form-actions finished-actions"><Link href="/contacts" className="button-primary">Voir mes contacts <ArrowRight size={16} /></Link>{job.status !== 'CANCELLED' && <a className="button-secondary" href={`/api/imports/${job.id}/report`}><Download size={16} /> Télécharger le rapport CSV</a>}</div></div>}
    </div>
    <aside className="import-sidebar"><div className="import-sidebar-card"><div className="sidebar-card-icon"><ShieldCheck size={19} /></div><strong>Une base fiable, c’est essentiel.</strong><p>Chaque adresse est contrôlée : syntaxe, domaine e-mail, doublons et adresses génériques sont vérifiés avant l’ajout.</p><div className="check-list-mini"><span><Check size={14} /> Vérification du format e-mail</span><span><Check size={14} /> Contrôle du domaine MX</span><span><Check size={14} /> Repérage des doublons</span><span><Check size={14} /> Adresses de rôle signalées</span></div></div><div className="import-sidebar-card sidebar-card-soft"><div className="soft-card-heading"><LockKeyhole size={17} /><strong>Confidentialité des données</strong></div><p>Le fichier est chiffré côté navigateur. Les morceaux temporaires sont supprimés après le traitement.</p><Link href="/settings">En savoir plus <ArrowRight size={14} /></Link></div><div className="import-support-note"><Info size={15} /><span>Pour un import volumineux, gardez cette fenêtre ouverte jusqu’à la fin du traitement.</span></div></aside>
  </div>;
}

function MappingSelect({ label, value, headers, onChange, required = false }: { label: string; value: number; headers: string[]; onChange: (value: number) => void; required?: boolean }) {
  return <div className="form-field"><label>{label}{required && <span className="required-star">*</span>}</label><div className="mapping-select-wrap"><select value={value} onChange={(event) => onChange(Number(event.target.value))}>{headers.map((header, index) => <option key={`${index}-${header}`} value={index}>{header}</option>)}</select><ChevronDown size={15} /></div></div>;
}
function Result({ label, value, tint }: { label: string; value: number; tint: string }) { return <div className={`import-result result-${tint}`}><span>{value.toLocaleString('fr-FR')}</span><small>{label}</small></div>; }
