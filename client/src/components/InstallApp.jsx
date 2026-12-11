import { useState } from 'react';
import { Download, Share, SquarePlus } from 'lucide-react';
import { useInstall } from '../lib/install';
import { Modal } from './ui';

/** "Install app" button. Shows nothing when the app is installed or the browser cannot install it. */
export default function InstallApp({ className = 'btn btn-outline' }) {
  const { mode, install } = useInstall();
  const [help, setHelp] = useState(false);
  if (!mode) return null;
  return (
    <>
      <button type="button" className={className} onClick={() => (mode === 'ios' ? setHelp(true) : install())}><Download className="h-4 w-4" /> Install app</button>
      <Modal open={help} onClose={() => setHelp(false)} title="Install on iPhone or iPad">
        <ol className="list-decimal space-y-3 pl-5 text-sm text-slate-700">
          <li>Open this website in <strong>Safari</strong>.</li>
          <li>Tap <Share className="inline h-4 w-4 align-text-bottom" /> <strong>Share</strong>.</li>
          <li>Tap <SquarePlus className="inline h-4 w-4 align-text-bottom" /> <strong>Add to Home Screen</strong>, then <strong>Add</strong>.</li>
        </ol>
      </Modal>
    </>
  );
}
