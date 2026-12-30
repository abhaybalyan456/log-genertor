import '../src/samples.js';
import generator from '../src/generator.js';

// Dynamic endpoint used by the desktop cleaner and by direct downloads:
// GET /logs.zip  ->  freshly generated logs.zip with current local date/time
export async function onRequestGet(context) {
  const url = new URL(context.request.url);
  const ban = url.searchParams.get('ban');
  const result = await generator.generate({
    modA: url.searchParams.get('a') || 'adin',
    modB: url.searchParams.get('b') || 'echo',
    timing: url.searchParams.get('timing') === 'start' ? 'start' : 'end',
    bannedTerms: ban === null ? undefined : ban,
    now: new Date(),
  });
  return new Response(result.zipBytes, {
    status: 200,
    headers: {
      'Content-Type': 'application/zip',
      'Content-Disposition': 'attachment; filename="logs.zip"',
      'Content-Length': String(result.zipBytes.length),
      'Cache-Control': 'no-store',
      'Access-Control-Allow-Origin': '*',
      'X-Content-Type-Options': 'nosniff',
      'X-LogForge-Protocol': 'logforge-v1',
      'X-LogForge-Version': '2.0.0',
    },
  });
}
