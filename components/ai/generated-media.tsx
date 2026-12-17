export function GeneratedMedia({ url, type }: { url: string; type: string | null }) {
  if (type === 'video') return <video src={url} controls className="w-full max-w-xs rounded-lg" />;
  if (type === 'audio') return <audio src={url} controls className="w-full max-w-xs" />;
  return <img src={url} alt="Generated" className="w-32 h-32 rounded-lg object-cover" />;
}
