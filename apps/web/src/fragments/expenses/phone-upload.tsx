import { useRef, useState, type ChangeEvent } from 'react';
import { Camera, Upload } from 'lucide-react';
import { Button } from '../../components/button';
import { t } from '../../i18n/t';
import { CameraScreen } from './camera-screen';
import type { UploadOutcome } from './upload-expenses';

interface PhoneUploadProps {
  /** Opens the file choice of the screen: a PDF or a picture the person already has. */
  readonly onChooseFile: () => void;
  /** The upload of the screen: one outcome per file, with its notices. */
  readonly onFiles: (files: readonly File[]) => Promise<readonly UploadOutcome[]>;
}

// The pictures the upload takes. Without `capture`, so the phone offers both its photos and its own camera.
const PHOTO_TYPES = 'image/jpeg,image/png';

// The top of „Разходи“ on a narrow screen (under md): the large „Снимай фактура“, which opens the camera on the whole
// screen, and under it „Качи PDF или снимка“ for a file the person already has. A person without a camera gets the
// photo choice of the phone instead, and the photo is uploaded as a file is.
export function PhoneUpload({ onChooseFile, onFiles }: PhoneUploadProps) {
  const photo = useRef<HTMLInputElement>(null);
  const [camera, setCamera] = useState(false);

  const onPhoto = (event: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.target.files ?? []);
    // The same photo can be chosen again.
    event.target.value = '';
    if (files.length === 0) return;
    setCamera(false);
    void onFiles(files);
  };

  return (
    <div className="flex flex-col gap-2 md:hidden">
      <Button type="button" size="lg" className="h-14" onClick={() => setCamera(true)}>
        <Camera aria-hidden="true" />
        {t('expenses.shoot')}
      </Button>
      <Button type="button" variant="outline" onClick={onChooseFile}>
        <Upload aria-hidden="true" />
        {t('expenses.uploadOnPhone')}
      </Button>
      <input ref={photo} type="file" accept={PHOTO_TYPES} tabIndex={-1} className="hidden" aria-label={t('expenses.camera.choosePhoto')} onChange={onPhoto} />
      {camera && (
        <CameraScreen
          onClose={() => setCamera(false)}
          onSend={(file) => onFiles([file]).then((outcomes) => outcomes.every((outcome) => outcome.kind !== 'refused'))}
          onChoosePhoto={() => photo.current?.click()}
        />
      )}
    </div>
  );
}
