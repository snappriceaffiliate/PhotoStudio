/** Originals, the client's preview, and the print files. */
import { useRef, useState } from 'react';
import { api } from '../api/client';
import { useConfirm } from '../components/ConfirmDialog';
import { bold, whatsappLink } from '../share/whatsapp';
import { chooseOutput, printPages, printProblems, shareWithClient } from './finish';
import { matchOriginals, type PhotoStore } from './photos';
import { PRINT_WIDTH, SHEET, STATUS_LABELS, type AlbumPage, type Design, type DesignSummary } from './types';

interface Props {
  design: Design; pages: AlbumPage[]; store: PhotoStore; studioName: string;
  beforeShare: () => Promise<void>; onChange: (design: Partial<Design>) => void;
}

export function albumMessage(title: string, link: string, studioName: string): string {
  return [`Hello, your album ${bold(title)} is ready to view.`, '', 'Turn the pages, then tap *Approve album* or tell us what to change.', '', link, '', `— ${bold(studioName)}`].join('\n');
}

/** Only the summary: the answer to sharing has no photos or pages in it. */
const summaryOf = (d: DesignSummary): Partial<Design> => ({
  status: d.status, share_token: d.share_token, client_comment: d.client_comment, answered_at: d.answered_at,
});

export function FinishPanel({ design, pages, store, studioName, beforeShare, onChange }: Props) {
  const confirm = useConfirm();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState('');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);
  const connected = design.photos.filter((p) => store.originals.has(p.id)).length;
  const link = design.share_token ? `${window.location.origin}/album/${design.share_token}` : '';

  async function run(work: () => Promise<string | void>) {
    setError('');
    setMessage('');
    try {
      const done = await work();
      if (done) setMessage(done);
    } catch (err) {
      if ((err as Error)?.name !== 'AbortError') setError(err instanceof Error ? err.message : 'Something went wrong. Try again.');
    } finally { setBusy(''); }
  }

  function connect(files: FileList | null) {
    if (!files?.length) return;
    const found = matchOriginals(design.photos, [...files], (f) => f.webkitRelativePath || f.name);
    store.setOriginals(found);
    setError(found.size ? '' : 'None of the selected photos were found in that folder. Choose the folder you uploaded from.');
  }

  const share = () => run(async () => {
    const watermark = design.watermarked && connected < design.photos.length;
    if (watermark && !(await confirm({
      title: 'Share with the watermark?', confirmLabel: 'Share anyway',
      message: 'This event\'s online photos have your watermark on them, so the album preview will too. Connect the original photos first for a clean preview.',
    }))) return;
    setBusy('Saving the album…');
    await beforeShare();
    const result = await shareWithClient(design, pages, store, (n) => setBusy(`Preparing page ${n} of ${pages.length}…`));
    onChange(summaryOf(result));
    return 'The client can now open the album with the link.';
  });

  const print = () => run(async () => {
    const { missing, smallPages } = printProblems(pages, store);
    const problems = [
      missing.length ? `${missing.length} photo${missing.length === 1 ? ' has' : 's have'} no original connected and will look soft in print.` : '',
      smallPages.length ? `Page ${smallPages.join(', ')} was edited from the online copies, below print quality.` : '',
      design.watermarked && missing.length ? 'Those photos also carry your watermark.' : '',
    ].filter(Boolean);
    if (problems.length && !(await confirm({ title: 'Make print files anyway?', message: problems.join(' '), confirmLabel: 'Make files' }))) return;
    const write = await chooseOutput();
    setBusy(`Making page 1 of ${pages.length}…`);
    await printPages(design, pages, store, write, (n) => setBusy(n < pages.length ? `Making page ${n + 1} of ${pages.length}…` : ''));
    return `${pages.length} print file${pages.length === 1 ? '' : 's'} saved.`;
  });

  return (
    <>
      <h2>1. Original photos</h2>
      <p className="panel-note">
        {connected ? `${connected} of ${design.photos.length} originals connected.` : 'Choose the folder you uploaded from. Your originals stay on this computer and are used for print quality.'}
      </p>
      <input ref={input} type="file" multiple hidden aria-label="Original photo folder" onChange={(e) => connect(e.target.files)}
        {...{ webkitdirectory: '' }} />
      <div className="panel-row"><button className="ghost" disabled={!!busy} onClick={() => input.current?.click()}>{connected ? 'Choose another folder' : 'Connect original photos'}</button></div>

      <h2>2. Client preview</h2>
      <p className="panel-note">Status: <strong>{STATUS_LABELS[design.status]}</strong></p>
      {design.client_comment && <blockquote>{design.client_comment}</blockquote>}
      <div className="panel-row"><button className="gold" disabled={!!busy || !pages.length} onClick={() => void share()}>{link ? 'Send the latest pages' : 'Create client preview'}</button></div>
      {link && (
        <>
          <input className="album-link" aria-label="Client link" readOnly value={link} onFocus={(e) => e.target.select()} />
          <div className="panel-row">
            <button className="ghost" onClick={() => void navigator.clipboard.writeText(link).then(() => setCopied(true), () => setError('Copy the link from the box above.'))}>{copied ? 'Copied' : 'Copy link'}</button>
            <a className="ghost" href={whatsappLink(albumMessage(design.title, link, studioName))} target="_blank" rel="noopener">WhatsApp</a>
            <a className="ghost" href={link} target="_blank" rel="noopener">Open</a>
            <button className="ghost" disabled={!!busy} onClick={() => void run(async () => {
              if (!(await confirm({ title: 'Stop sharing this album?', message: 'The client\'s link stops working. Sharing again makes a new link.', confirmLabel: 'Stop sharing', danger: true }))) return;
              onChange(summaryOf(await api<DesignSummary>(`/designs/${design.id}/share`, { method: 'DELETE' })));
            })}>Stop sharing</button>
          </div>
        </>
      )}

      <h2>3. Print files</h2>
      <p className="panel-note">One JPG for each page: {SHEET.label}, {PRINT_WIDTH.toLocaleString('en-IN')} pixels wide, {SHEET.dpi} DPI. Ask your lab whether it needs extra bleed.</p>
      <div className="panel-row"><button className="gold" disabled={!!busy || !pages.length} onClick={() => void print()}>Make print files</button></div>
      {busy && <p className="panel-note" role="status">{busy}</p>}
      {message && <p className="panel-note good" role="status">{message}</p>}
      {error && <p className="album-error" role="alert">{error}</p>}
    </>
  );
}
