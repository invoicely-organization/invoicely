import { useEffect, useRef, useState } from 'react';
import { Check, ImagePlus, LoaderCircle } from 'lucide-react';
import { Button } from '../../components/button';
import { ConfirmDialog } from '../../components/confirm-dialog';
import { Dialog, DialogContent, DialogTitle } from '../../components/modal';
import { toast } from '../../components/toast';
import { t } from '../../i18n/t';
import { pdfOfPages, photoCut, type PhotographedPage } from './pages-pdf';

interface CameraScreenProps {
  readonly onClose: () => void;
  /**
   * The PDF of the photographed pages of one invoice. Resolves true when it became an expense; on false the pages
   * stay in the camera, to be sent again.
   */
  readonly onSend: (file: File) => Promise<boolean>;
  /** Opens the photo choice of the phone: what the person gets without a camera. */
  readonly onChoosePhoto: () => void;
}

type CameraState = 'starting' | 'live' | 'unavailable';

const JPEG_QUALITY = 0.85;

// The back camera, in the largest picture up to 2560 x 1440 the phone gives.
const CAMERA: MediaStreamConstraints = { audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 2560 }, height: { ideal: 1440 } } };

// The name of the file of one photographed invoice, by the minute it was sent: „Снимана фактура 17.12.2026 14.05.pdf“.
function fileName(now: Date): string {
  const two = (value: number) => String(value).padStart(2, '0');
  const when = `${two(now.getDate())}.${two(now.getMonth() + 1)}.${now.getFullYear()} ${two(now.getHours())}.${two(now.getMinutes())}`;
  return t('expenses.camera.fileName', { when });
}

// What the frame shows of the camera right now, as a page: a JPEG of the size `photoCut` gives. Null when the
// browser gives no picture.
async function photograph(video: HTMLVideoElement): Promise<PhotographedPage | null> {
  if (video.videoWidth === 0 || video.videoHeight === 0) return null;
  const cut = photoCut({ width: video.videoWidth, height: video.videoHeight }, { width: video.clientWidth, height: video.clientHeight });
  const canvas = document.createElement('canvas');
  canvas.width = cut.pageWidth;
  canvas.height = cut.pageHeight;
  const context = canvas.getContext('2d');
  if (context === null) return null;
  context.drawImage(video, cut.x, cut.y, cut.width, cut.height, 0, 0, cut.pageWidth, cut.pageHeight);
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', JPEG_QUALITY));
  if (blob === null) return null;
  return { jpeg: new Uint8Array(await blob.arrayBuffer()), width: cut.pageWidth, height: cut.pageHeight };
}

// The camera of „Разходи“ on a phone, on the whole screen (the approved prototype, `CameraScreen`): the picture of the
// back camera in a frame, „Целият лист да е в рамката“. The round button photographs a page, and an invoice can have
// several; „Готово“ makes one PDF of them in the browser and sends it as one document, the camera stays open for the
// next invoice with the pages at zero, and the top says how many invoices have been sent. While a PDF travels nothing
// can be photographed; one that was not accepted keeps its pages. Without a camera (the permission is refused, or the
// browser has none) there is no black screen: the photo choice of the phone opens, and the screen says so with a button
// to open it again. Closing with pages that are not sent asks first.
export function CameraScreen({ onClose, onSend, onChoosePhoto }: CameraScreenProps) {
  const video = useRef<HTMLVideoElement>(null);
  const [state, setState] = useState<CameraState>('starting');
  const [pages, setPages] = useState<readonly PhotographedPage[]>([]);
  const [sent, setSent] = useState(0);
  // What it is doing now: taking the picture of a page, or sending the PDF.
  const [doing, setDoing] = useState<'shot' | 'send' | null>(null);
  const busy = doing !== null;
  const [leaving, setLeaving] = useState(false);

  // The newest of it in a ref: the camera is started once, whatever the screen passes later.
  const choosePhoto = useRef(onChoosePhoto);
  choosePhoto.current = onChoosePhoto;

  useEffect(() => {
    let closed = false;
    let stream: MediaStream | null = null;
    const without = () => {
      if (closed) return;
      setState('unavailable');
      choosePhoto.current();
    };
    // `mediaDevices` is missing on a page that is not served over https and in an old browser.
    const devices = navigator.mediaDevices as MediaDevices | undefined;
    if (devices?.getUserMedia === undefined) {
      without();
    } else {
      devices.getUserMedia(CAMERA).then((got) => {
        if (closed) {
          got.getTracks().forEach((track) => track.stop());
          return;
        }
        stream = got;
        if (video.current !== null) video.current.srcObject = got;
      }, without);
    }
    return () => {
      closed = true;
      stream?.getTracks().forEach((track) => track.stop());
    };
  }, []);

  const shoot = async () => {
    if (video.current === null || busy) return;
    setDoing('shot');
    const page = await photograph(video.current);
    setDoing(null);
    if (page === null) {
      toast.error(t('expenses.camera.shotFailed'));
      return;
    }
    setPages((shot) => [...shot, page]);
  };

  const send = async () => {
    if (pages.length === 0 || busy) return;
    setDoing('send');
    const accepted = await onSend(new File([pdfOfPages(pages)], fileName(new Date()), { type: 'application/pdf' }));
    setDoing(null);
    if (!accepted) return;
    setPages([]);
    setSent((n) => n + 1);
  };

  const close = () => {
    if (pages.length > 0) setLeaving(true);
    else onClose();
  };

  return (
    <Dialog open onOpenChange={(open) => !open && close()}>
      {/* The dialog of components, on the whole screen and black, with its padding; its own button at the top right closes it. */}
      <DialogContent
        aria-describedby={undefined}
        className="inset-0 flex max-w-none translate-x-0 translate-y-0 flex-col gap-4 overflow-hidden rounded-none bg-black text-white"
        onInteractOutside={(event) => event.preventDefault()}
      >
        <DialogTitle className="sr-only">{t('expenses.camera.title')}</DialogTitle>
        <p role="status" className="flex min-h-6 items-center pr-12 text-sm">
          {sent > 0 ? t('expenses.camera.sent', { n: sent }) : state === 'unavailable' ? '' : t('expenses.camera.aim')}
        </p>

          {state === 'unavailable' ? (
            <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-4 rounded-3xl bg-stone-800 p-6 text-center">
              <p className="font-display text-xl font-bold">{t('expenses.camera.unavailable')}</p>
              <p className="text-sm text-white/70">{t('expenses.camera.unavailableHint')}</p>
              <Button type="button" size="lg" onClick={onChoosePhoto}>
                <ImagePlus aria-hidden="true" />
                {t('expenses.camera.choosePhoto')}
              </Button>
            </div>
          ) : (
            <>
              <div className="relative min-h-0 flex-1 overflow-hidden rounded-3xl border-2 border-dashed border-white/50 bg-stone-800">
                <video ref={video} autoPlay playsInline muted className="size-full object-cover" onPlaying={() => setState('live')} />
                <p className="absolute inset-x-0 bottom-0 bg-black/50 px-3 py-2 text-center text-sm">
                  {state === 'starting' ? t('expenses.camera.starting') : pages.length === 0 ? t('expenses.camera.frame') : t('expenses.camera.pagesShot', { n: pages.length })}
                </p>
              </div>
              {/* The bar stays clear of the home indicator of an iPhone. */}
              <div className="mb-safe-bottom flex items-center justify-between gap-3 py-2">
                <span className="w-28 shrink-0 text-xs text-white/70">{pages.length > 0 ? t('expenses.camera.pages', { n: pages.length }) : ''}</span>
                <button
                  type="button"
                  disabled={state !== 'live' || busy}
                  onClick={() => void shoot()}
                  aria-label={pages.length === 0 ? t('expenses.camera.shoot') : t('expenses.camera.shootNext')}
                  className="size-18 shrink-0 rounded-full border-4 border-white bg-white/30 outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-black active:bg-white disabled:opacity-40"
                />
                <Button type="button" className="w-28" disabled={pages.length === 0 || busy} onClick={() => void send()}>
                  {doing === 'send' ? <LoaderCircle aria-hidden="true" className="animate-spin motion-reduce:animate-none" /> : <Check aria-hidden="true" />}
                  {t('expenses.camera.done')}
                </Button>
              </div>
            </>
          )}
      </DialogContent>
      <ConfirmDialog
        open={leaving}
        onOpenChange={setLeaving}
        title={t('expenses.camera.leaveTitle', { n: pages.length })}
        description={t('expenses.camera.leaveText')}
        actionLabel={t('expenses.camera.leave')}
        cancelLabel={t('expenses.camera.stay')}
        onConfirm={onClose}
      />
    </Dialog>
  );
}
