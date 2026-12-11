import { useEffect, useRef } from 'react';
import { ExternalLink, PlayCircle } from 'lucide-react';
import { RichText } from './ui';

function embedUrl(url) {
  if (!url) return null;
  try {
    const u = new URL(url);
    const host = u.hostname.replace(/^www\./, '');
    if (host === 'youtu.be') return `https://www.youtube-nocookie.com/embed/${u.pathname.slice(1)}?rel=0`;
    if (host.endsWith('youtube.com')) {
      const id = u.searchParams.get('v') || u.pathname.split('/').filter(Boolean).pop();
      return `https://www.youtube-nocookie.com/embed/${id}?rel=0`;
    }
    if (host === 'vimeo.com') return `https://player.vimeo.com/video/${u.pathname.split('/').filter(Boolean)[0]}`;
    if (host === 'player.vimeo.com') return url;
    if (host === 'drive.google.com') return url.replace(/\/view.*$/, '/preview');
    if (host === 'loom.com') return url.replace('/share/', '/embed/');
  } catch {
    return null;
  }
  return null;
}

/**
 * A picture address for a thumbnail. A Cloudinary video file (.mp4 ...) cannot be shown as an
 * image, so it is turned into a still frame of the video (same address with .jpg).
 */
export function stillImage(url) {
  if (!url) return url;
  return url.replace(/^(https:\/\/res\.cloudinary\.com\/[^/]+\/video\/upload\/[^?#]+)\.(mp4|mov|webm|m4v|avi|mkv|ogv|3gp)(\?[^#]*)?$/i, '$1.jpg$3');
}

/**
 * Plays a video, with an optional button (linkUrl, linkLabel) and optional text with links (extraHtml) underneath.
 */
export default function VideoPlayer({ linkUrl, linkLabel, extraHtml, ...props }) {
  if (!linkUrl && !extraHtml) return <Player {...props} />;
  return (
    <div>
      <Player {...props} />
      {linkUrl && (
        <div className="mt-3 flex justify-center sm:justify-start">
          <a href={linkUrl} target="_blank" rel="noopener noreferrer" className="btn btn-green">
            {linkLabel || 'Open link'} <ExternalLink className="h-4 w-4" />
          </a>
        </div>
      )}
      {extraHtml && <RichText html={extraHtml} className="mt-4 break-words rounded-xl border border-slate-200 bg-white p-4 text-left text-slate-700" />}
    </div>
  );
}

/**
 * Plays YouTube, Vimeo, Google Drive, Loom or direct video files (e.g. Cloudinary).
 * Direct files stream with HTTP range requests, so playback starts before the file downloads.
 * onProgress(pct) is called as the member watches, for learning-progress tracking.
 */
function Player({ url, poster, title, onProgress }) {
  const lastSent = useRef(0);
  const embed = embedUrl(url);

  useEffect(() => { lastSent.current = 0; }, [url]);

  if (!url) {
    return (
      <div className="flex aspect-video w-full flex-col items-center justify-center gap-2 rounded-2xl bg-slate-100 text-slate-500">
        <PlayCircle className="h-10 w-10" />
        <p className="text-sm">This video will be available soon.</p>
      </div>
    );
  }

  if (embed) {
    return (
      <div className="aspect-video w-full overflow-hidden rounded-2xl bg-black shadow-lg">
        <iframe src={embed} title={title || 'Video'} className="h-full w-full" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; fullscreen" allowFullScreen loading="lazy" referrerPolicy="strict-origin-when-cross-origin" />
      </div>
    );
  }

  const onTime = (e) => {
    if (!onProgress) return;
    const v = e.currentTarget;
    if (!v.duration) return;
    const pct = Math.floor((v.currentTime / v.duration) * 100);
    if (pct - lastSent.current >= 10 || (pct >= 90 && lastSent.current < 90)) {
      lastSent.current = pct;
      onProgress(pct);
    }
  };

  return (
    <div className="aspect-video w-full overflow-hidden rounded-2xl bg-black shadow-lg">
      <video src={url} poster={stillImage(poster) || undefined} controls playsInline preload="metadata" controlsList="nodownload"
        className="h-full w-full" onTimeUpdate={onTime} onContextMenu={(e) => e.preventDefault()}>
        <track kind="captions" />
      </video>
    </div>
  );
}

/** Opens embedded players with an explicit "watched" action, since iframes do not report progress. */
export const isEmbedded = (url) => Boolean(embedUrl(url));
