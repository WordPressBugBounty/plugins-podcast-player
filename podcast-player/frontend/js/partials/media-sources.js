/**
 * Which file plays, and how (8.5.0, video podcasting).
 *
 * HLS first when the feed has it: built in on Apple's engine (Safari, every iPhone browser) and
 * through hls.js everywhere else; then the MP4; then the audio. Chrome answers "maybe" to the HLS
 * type but failed with error 4 on Android, so the answer alone isn't trusted.
 *
 * Ported from: universal-pp/packages/player/src/media-sources.js
 */

const HLS_TYPE = 'application/vnd.apple.mpegurl';

/**
 * The episode's usable media, or null.
 *
 * Feed episodes with video carry `media` (Prepare_Front_New::get_media_set). Others (WordPress
 * posts, single-link players, data cached before 8.5.0) are described from `src` and `mediatype`.
 *
 * @param {Object} details Episode data.
 * @return {Object|null} `{ audio, video, primary }`
 */
export function episodeMedia(details) {
	if (!details) return null;
	const media = details.media;
	if (media && 'object' === typeof media && (isSource(media.audio) || isSource(media.video))) {
		return {
			audio: isSource(media.audio) ? media.audio : null,
			video: isSource(media.video) ? media.video : null,
			primary: 'video' === media.primary && isSource(media.video) ? 'video' : isSource(media.audio) ? 'audio' : 'video',
		};
	}
	const url = decodeUrl(details.src);
	if (!isWebUrl(url)) return null;
	const source = { url, type: details.source_mime || '', hls: true === details.is_hls || 1 === Number(details.is_hls) };
	return 'video' === details.mediatype
		? { audio: null, video: source, primary: 'video' }
		: { audio: source, video: null, primary: 'audio' };
}

/**
 * Listening or watching an episode: the visitor's own Listen / Watch choice wins; else "Show
 * video first"; else the feed's main file. Episodes with only one of them play that.
 *
 * Ported from: universal-pp/packages/player/src/player.js#kindFor
 *
 * @param {Object} media `{ audio, video, primary }`.
 * @param {Object} prefs `{ choice: 'audio'|'video'|null, videoFirst: boolean }`.
 * @return {string} 'audio' or 'video'.
 */
export function kindFor(media, { choice = null, videoFirst = false } = {}) {
	if (!media || !media.audio) return 'video';
	if (!media.video) return 'audio';
	if ('audio' === choice || 'video' === choice) return choice;
	return videoFirst ? 'video' : media.primary;
}

/** Whether an episode has something to watch. */
export function hasVideo(details) {
	const media = episodeMedia(details);
	return !!(media && media.video);
}

/** Built-in HLS only on Apple's engine, and only if it also says it can play it. */
export function nativeHlsSupported(nav = globalThis.navigator, probe = null) {
	if (!/Apple/.test((nav && nav.vendor) || '')) return false;
	try {
		const element = probe || (globalThis.document ? globalThis.document.createElement('video') : null);
		return !!(element && element.canPlayType(HLS_TYPE));
	} catch (e) {
		return false;
	}
}

/**
 * The attempts for one episode, in order: each `{ kind: 'audio'|'video', url, mode }`, where mode
 * is 'file' (the element plays the URL), 'native' (built-in HLS) or 'hlsjs'. Watching falls back
 * to the MP4, then to the audio; listening to a video-only episode plays its video.
 */
export function playbackPlan(media, kind, { nativeHls = false } = {}) {
	if (!media) return [];
	const steps = [];
	const add = (source, as) => {
		if (!isSource(source)) return;
		steps.push({ kind: as, url: decodeUrl(source.url), mode: source.hls ? (nativeHls ? 'native' : 'hlsjs') : 'file' });
		if ('video' === as && source.hls && isWebUrl(source.fallbackUrl)) steps.push({ kind: as, url: decodeUrl(source.fallbackUrl), mode: 'file' });
	};
	if ('video' === kind || !media.audio) add(media.video, 'video');
	add(media.audio, 'audio');
	return steps;
}

/** What the download button offers: the audio file, else the MP4; nothing for HLS only. */
export function downloadUrl(media) {
	if (!media) return '';
	if (isSource(media.audio) && !media.audio.hls) return decodeUrl(media.audio.url);
	if (isSource(media.video)) return !media.video.hls ? decodeUrl(media.video.url) : isWebUrl(media.video.fallbackUrl) ? decodeUrl(media.video.fallbackUrl) : '';
	return '';
}

/** URLs in the page data are HTML-escaped (`&#038;`); the element needs the plain URL. */
export function decodeUrl(value) {
	return String(value || '').replace(/&#0?38;|&amp;/g, '&');
}

function isSource(source) {
	return !!source && 'object' === typeof source && isWebUrl(decodeUrl(source.url));
}

function isWebUrl(value) {
	try {
		return ['http:', 'https:'].includes(new URL(decodeUrl(value)).protocol);
	} catch (e) {
		return false;
	}
}
