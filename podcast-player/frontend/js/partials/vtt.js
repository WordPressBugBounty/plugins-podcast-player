/**
 * Caption cues ([start, end, text]) as WebVTT, for the <track> of a watched video (8.5.0): the
 * browser draws them in the visitor's own caption style, also in fullscreen and
 * picture-in-picture. Takes the cues rather than reading the transcript, so the video player
 * file shares nothing with public.build.js.
 *
 * Ported from: universal-pp/packages/player/src/features/vtt.js#toVtt
 */
export function toVtt(cues) {
	const lines = ['WEBVTT', ''];
	(cues || []).forEach(([start, end, text]) => {
		if (!isFinite(start) || 'string' !== typeof text || !text.trim()) return;
		lines.push(time(start) + ' --> ' + time(end));
		lines.push(text.trim().replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\n{2,}/g, '\n'));
		lines.push('');
	});
	return lines.join('\n');
}

function time(seconds) {
	const ms = Math.round(Math.max(0, seconds) * 1000);
	const pad = (value, size = 2) => String(value).padStart(size, '0');
	return pad(Math.floor(ms / 3600000)) + ':' + pad(Math.floor(ms / 60000) % 60) + ':' + pad(Math.floor(ms / 1000) % 60) + '.' + pad(ms % 1000, 3);
}
