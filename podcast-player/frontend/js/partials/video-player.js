/**
 * The video player (8.5.0, video podcasting): a design of its own, in the style of YouTube and
 * Vimeo, separate from the audio player. One row of controls over the bottom of the picture on a
 * dark gradient; in the List and Grid window also a top row with the title, Minimize and Close.
 *
 * Built as its own file (video.build.js, with podcast-player-video.css), loaded the first time a
 * player shows a video episode, so audio-only players never download it. The player passes in
 * what it needs (video-view.js), so this file shares nothing with public.build.js.
 *
 * The controls show before Play, while paused, while the pointer moves and whenever a control has
 * keyboard focus; they hide 2.5 s after the pointer stops while playing. Keys (focus inside the
 * video player, YouTube's): k or Space play/pause, j back 10, l forward 30, f fullscreen,
 * c captions, m mute.
 *
 * Ported from: universal-pp/packages/player/src/video.js
 */
import { ppString } from './a11y';
import { toVtt } from './vtt';

const RATES = [0.8, 1, 1.2, 1.5, 2];
const IDLE_MS = 2500;
// Chrome and Safari let a page move their caption box (placeCues).
const WEBKIT_CUES = 'undefined' !== typeof CSS && CSS.supports && CSS.supports('selector(video::-webkit-media-text-track-container)');
// Phones and tablets: no hover.
const TOUCH_SCREEN = 'undefined' !== typeof matchMedia && matchMedia('(hover: none)').matches;
const MEDIA_EVENTS = ['play', 'playing', 'pause', 'ended', 'waiting', 'canplay', 'timeupdate', 'durationchange', 'loadedmetadata', 'ratechange', 'volumechange', 'emptied', 'seeked', 'enterpictureinpicture', 'leavepictureinpicture'];

// The icon each control uses, from the site's icon set (Settings > Design > "Player icon set").
const ICONS = {
	play: 'pp-play', pause: 'pp-pause', next: 'pp-next', back: 'pp-rotate-ccw', forward: 'pp-rotate-cw',
	close: 'pp-x', minimize: 'pp-window-minimize', replay: 'pp-replay', pip: 'pp-pip',
	volume: 'pp-volume', mute: 'pp-volume-off', fullscreen: 'pp-fullscreen',
};

// Tabler drawings (MIT, see credits.txt), used only when the page has no icon of that name (for
// example a player added by a page builder after the page's icons were printed).
const STROKE = '<path fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="';
const FALLBACK = {
	'pp-play': '<path fill="currentColor" d="M6 4v16a1 1 0 0 0 1.524.852l13-8a1 1 0 0 0 0-1.704l-13-8A1 1 0 0 0 6 4"/>',
	'pp-pause': '<path fill="currentColor" d="M9 4H7a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h2a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2m8 0h-2a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h2a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2"/>',
	'pp-next': '<path fill="currentColor" d="M3 5v14a1 1 0 0 0 1.504.864l12-7a1 1 0 0 0 0-1.728l-12-7A1 1 0 0 0 3 5m17-1a1 1 0 0 1 .993.883L21 5v14a1 1 0 0 1-1.993.117L19 19V5a1 1 0 0 1 1-1"/>',
	'pp-rotate-ccw': STROKE + 'M7 9L4 6l3-3M15.997 17.918A6.002 6.002 0 0 0 15 6H4m2 8v6m3-4.5v3a1.5 1.5 0 0 0 3 0v-3a1.5 1.5 0 0 0-3 0"/>',
	'pp-rotate-cw': STROKE + 'M5.007 16.478A6 6 0 0 1 9 6h11m-5 9.5v3a1.5 1.5 0 0 0 3 0v-3a1.5 1.5 0 0 0-3 0M17 9l3-3l-3-3M9 14h1.5a1.5 1.5 0 0 1 0 3H10h.5a1.5 1.5 0 0 1 0 3H9"/>',
	'pp-x': STROKE + 'M18 6L6 18M6 6l12 12"/>',
	'pp-window-minimize': STROKE + 'M5 12h14"/>',
	'pp-replay': STROKE + 'M20 11A8.1 8.1 0 0 0 4.5 9M4 5v4h4m-4 4a8.1 8.1 0 0 0 15.5 2m.5 4v-4h-4"/>',
	'pp-pip': STROKE + 'M11 19H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v4M14 15a1 1 0 0 1 1-1h5a1 1 0 0 1 1 1v3a1 1 0 0 1-1 1h-5a1 1 0 0 1-1-1z"/>',
	'pp-volume': STROKE + 'M15 8a5 5 0 0 1 0 8m2.7-11a9 9 0 0 1 0 14M6 15H4a1 1 0 0 1-1-1v-4a1 1 0 0 1 1-1h2l3.5-4.5A.8.8 0 0 1 11 5v14a.8.8 0 0 1-1.5.5z"/>',
	'pp-volume-off': STROKE + 'M15 8a5 5 0 0 1 1.912 4.934m-1.377 2.602A5 5 0 0 1 15 16m2.7-11a9 9 0 0 1 2.362 11.086m-1.676 2.299A9 9 0 0 1 17.7 19M9.069 5.054L9.5 4.5A.8.8 0 0 1 11 5v2m0 4v8a.8.8 0 0 1-1.5.5L6 15H4a1 1 0 0 1-1-1v-4a1 1 0 0 1 1-1h2l1.294-1.664M3 3l18 18"/>',
	'pp-fullscreen': STROKE + 'M4 8V6a2 2 0 0 1 2-2h2M4 16v2a2 2 0 0 0 2 2h2m8-16h2a2 2 0 0 1 2 2v2m-4 12h2a2 2 0 0 0 2-2v-2"/>',
};

function icon(name) {
	const id = ICONS[name];
	const inner = document.getElementById('icon-' + id)
		? '<use href="#icon-' + id + '" xlink:href="#icon-' + id + '"></use>'
		: FALLBACK[id];
	return '<svg class="icon icon-' + id + '" aria-hidden="true" role="img" focusable="false" viewBox="0 0 24 24">' + inner + '</svg>';
}

/**
 * @param view the player (video-view.js): on(), toggle(), fullscreen(), episode(), skip(),
 *   setPlaybackRate(), captions(), toggleCaptions(), minimizeVideo(), closeVideo(),
 *   nextEpisode(), playNext(), continuesAfterEnd(), media(), formatTime()
 */
export function attachVideoPlayer(view, area, video) {
	return new VideoPlayer(view, area, video);
}

class VideoPlayer {
	constructor(view, area, video) {
		this.view = view;
		this.area = area;
		this.video = video;
		// Loaded after the video started (a first Watch on a slow connection): its "play" has passed.
		this.played = !video.paused;
		this.track = null;
		area.classList.add('pp-vp');
		area.tabIndex = -1;
		area.insertAdjacentHTML('beforeend', markup());
		const $ = (selector) => area.querySelector(selector);
		this.nodes = {
			title: $('.pp-vp__title'), start: $('.pp-vp__start'), length: $('.pp-vp__length'), seek: $('.pp-vp__seek'),
			tip: $('.pp-vp__tip'), current: $('.pp-vp__current'), duration: $('.pp-vp__duration'), toggle: $('[data-vp="toggle"]'),
			rate: $('[data-vp="speed"]'), rates: $('.pp-vp__rates'), captions: $('[data-vp="captions"]'), mute: $('[data-vp="mute"]'),
			pip: $('[data-vp="pip"]'), announce: $('.pp-vp__announce'), end: $('.pp-vp__end'), next: $('[data-vp="next"]'),
			nextLabel: $('.pp-vp__next-label'), nextImage: $('.pp-vp__next-image'), pipNote: $('.pp-vp__pip-note'), center: $('[data-vp="center"]'),
		};
		this.label();
		this.nodes.pip.hidden = !pictureInPictureSupported(video);
		const on = (node, type, handler) => view.on(node, type, handler);
		on(area, 'click', (event) => this.click(event));
		// In the browser's own fullscreen player a double-click is the browser's (it leaves fullscreen).
		on(video, 'dblclick', () => { if (!this.isFullscreen()) view.fullscreen(video); });
		// Firefox shows no controls in its fullscreen player unless the video asks for them (Chrome
		// always shows its own; Safari's engine is left as it is).
		if (!WEBKIT_CUES) on(video, 'fullscreenchange', () => { video.controls = this.isFullscreen(); });
		area.classList.toggle('is-touch', TOUCH_SCREEN);
		on(area, 'pointerdown', (event) => {
			this.pointerType = event.pointerType;
			// Read now: the tap's own focus shows the controls (focusin) before its click arrives.
			this.idleAtDown = area.classList.contains('is-idle');
			area.classList.toggle('is-touch', 'touch' === event.pointerType);
		});
		on(area, 'pointermove', (event) => { if ('touch' !== event.pointerType) this.wake(); });
		on(area, 'pointerleave', () => this.sleepSoon(300));
		on(area, 'focusin', () => this.wake());
		on(area, 'keydown', (event) => this.keys(event));
		on(this.nodes.seek, 'input', () => { this.nodes.current.textContent = view.formatTime(Number(this.nodes.seek.value)); this.wake(); });
		on(this.nodes.seek, 'change', () => { if (video.readyState > 0) video.currentTime = Number(this.nodes.seek.value); });
		on(this.nodes.seek, 'pointermove', (event) => this.tip(event));
		// Artwork that can't load leaves the card with its title only.
		on(this.nodes.nextImage, 'error', () => { this.nodes.nextImage.hidden = true; });
		on(this.nodes.seek, 'pointerleave', () => { this.nodes.tip.hidden = true; });
		// A click anywhere outside the speed menu closes it, as for any floating menu.
		const speed = area.querySelector('.pp-vp__speed');
		// A click on the picture that closes it doesn't also pause (YouTube).
		on(document, 'pointerdown', (event) => {
			if (this.nodes.rates.hidden || event.composedPath().includes(speed)) return;
			this.menu(false);
			this.closedMenuAt = Date.now();
		});
		// Keyboard focus that leaves the menu closes it too. Only for a new focus outside it: a
		// click on an item in Safari blurs without moving focus (no relatedTarget).
		on(speed, 'focusout', (event) => {
			if (!this.nodes.rates.hidden && event.relatedTarget && !speed.contains(event.relatedTarget)) this.menu(false);
		});
		MEDIA_EVENTS.forEach((type) => on(video, type, () => this.render(type)));
		this.refresh();
		if (this.played) {
			area.classList.toggle('is-waiting', video.readyState < 3);
			this.wake();
		}
	}

	/** The names that never change, set as text (translations never become markup). */
	label() {
		const area = this.area;
		const name = (selector, text, title = text) => area.querySelectorAll(selector).forEach((node) => {
			node.setAttribute('aria-label', text);
			if (title) node.title = title;
		});
		name('[data-vp="minimize"]', ppString('vpMinimize', 'Minimize: keep listening in the bar'));
		name('[data-vp="close"]', ppString('vpClose', 'Close video'));
		name('[data-vp="back"]', ppString('vpBack', 'Back 10 seconds'), ppString('vpBack', 'Back 10 seconds') + ' (j)');
		name('[data-vp="forward"]', ppString('vpForward', 'Forward 30 seconds'), ppString('vpForward', 'Forward 30 seconds') + ' (l)');
		name('[data-vp="captions"]', ppString('vpCaptionsButton', 'CC (captions)'), ppString('vpCaptions', 'Captions') + ' (c)');
		name('[data-vp="pip"]', ppString('vpPip', 'Picture-in-picture'));
		name('[data-vp="fullscreen"]', ppString('fullscreen', 'Fullscreen'), ppString('fullscreen', 'Fullscreen') + ' (f)');
		name('.pp-vp__seek', ppString('seek', 'Playback position'), '');
		// The speed menu's items are named by their visible text ("1.5x").
		area.querySelector('.pp-vp__replay-label').textContent = ppString('vpReplay', 'Replay');
		area.querySelector('.pp-vp__next-kicker').textContent = ppString('vpUpNext', 'Next episode');
		area.querySelector('.pp-vp__pip-note p').textContent = ppString('vpPipPlaying', 'Playing in picture-in-picture');
		area.querySelector('[data-vp="pip-back"] span').textContent = ppString('vpPipBack', 'Bring it back');
	}

	/** Focus for a window that just opened: the large Play button before Play, else Play/Pause. */
	focusControl() {
		(this.played ? this.nodes.toggle : this.nodes.start).focus({ preventScroll: true });
	}

	/** Called by the player when the episode, its captions or the window change. */
	refresh() {
		const episode = this.view.episode() || {};
		const length = episode.length || '';
		this.nodes.title.textContent = episode.title || '';
		this.nodes.length.textContent = length;
		this.nodes.start.setAttribute('aria-label', length
			? ppString('vpPlayVideoLen', 'Play video, %s').replace('%s', length)
			: ppString('vpPlayVideo', 'Play video'));
		const captions = this.view.captions();
		this.nodes.captions.hidden = !captions.available;
		this.nodes.captions.setAttribute('aria-pressed', String(captions.available && captions.on));
		this.syncTrack(captions);
		this.render();
	}

	render(type = '') {
		const { video, nodes, view } = this;
		if ('emptied' === type) { this.played = false; this.setTrack(null); }
		// The large Play button disappears once it plays: keyboard focus moves to Play/Pause, at
		// once (in the next frame, Chrome had already dropped the focus to the page). Only for
		// keyboard focus, so a click doesn't leave a focus ring on Play/Pause; and always inside
		// the video window, where focus must stay.
		const moveFocus = 'play' === type && document.activeElement === nodes.start
			&& (nodes.start.matches(':focus-visible') || !!this.area.closest('dialog[open]'));
		if ('play' === type) this.played = true;
		// Keyboard focus on the end screen or the picture-in-picture note when it closes would
		// fall to the page: it goes back to the controls.
		const active = document.activeElement;
		let refocus = null;
		if (['play', 'emptied', 'seeked'].includes(type)) {
			if (!nodes.end.hidden && nodes.end.contains(active)) refocus = 'control';
			nodes.end.hidden = true;
		}
		// The player's own "ended" handler runs first and may start the next episode; only when it
		// doesn't, the end screen shows.
		if ('ended' === type) setTimeout(() => this.showEnd(), 0);
		if ('enterpictureinpicture' === type || 'leavepictureinpicture' === type) {
			const inPip = 'enterpictureinpicture' === type;
			// In: focus in the player moves to "Bring it back" (the controls hide). Out: from
			// "Bring it back" to the picture-in-picture button.
			if (inPip && this.area.contains(active)) refocus = 'pip-back';
			if (!inPip && !nodes.pipNote.hidden && nodes.pipNote.contains(active)) refocus = 'pip';
			nodes.pipNote.hidden = !inPip;
			if (inPip) nodes.end.hidden = true;
			this.area.classList.toggle('is-pip', inPip);
		}
		const paused = video.paused;
		this.area.classList.toggle('is-started', this.played);
		this.area.classList.toggle('is-paused', paused);
		if (moveFocus) nodes.toggle.focus({ preventScroll: true });
		if ('control' === refocus) this.focusControl();
		if ('pip-back' === refocus) this.area.querySelector('[data-vp="pip-back"]').focus({ preventScroll: true });
		if ('pip' === refocus) {
			// Narrow players hide the button (podcast-player-video.scss): Play/Pause then.
			nodes.pip.focus({ preventScroll: true });
			if (document.activeElement !== nodes.pip) nodes.toggle.focus({ preventScroll: true });
		}
		if ('waiting' === type && !paused) this.area.classList.add('is-waiting');
		if (['playing', 'canplay', 'pause', 'emptied', 'seeked'].includes(type)) this.area.classList.remove('is-waiting');
		const toggleName = paused ? ppString('vpPlay', 'Play') : ppString('vpPause', 'Pause');
		nodes.toggle.setAttribute('aria-label', toggleName);
		nodes.toggle.title = toggleName + ' (k)';
		nodes.center.setAttribute('aria-label', toggleName);
		const duration = isFinite(video.duration) ? video.duration : 0;
		if (document.activeElement !== nodes.seek || 'timeupdate' !== type) {
			nodes.seek.max = Math.floor(duration);
			nodes.seek.value = Math.floor(video.currentTime);
			nodes.current.textContent = view.formatTime(video.currentTime);
		}
		nodes.duration.textContent = view.formatTime(duration);
		nodes.seek.setAttribute('aria-valuetext', ppString('timeOf', '%1$s of %2$s')
			.replace('%1$s', view.formatTime(video.currentTime))
			.replace('%2$s', view.formatTime(duration)));
		nodes.seek.style.setProperty('--pp-vp-progress', duration ? (video.currentTime / duration * 100) + '%' : '0%');
		nodes.rate.textContent = video.playbackRate + 'x';
		nodes.rate.setAttribute('aria-label', ppString('vpSpeed', 'Playback speed %sx').replace('%s', video.playbackRate));
		const muted = video.muted || 0 === video.volume;
		const muteName = muted ? ppString('vpUnmute', 'Unmute') : ppString('vpMute', 'Mute');
		nodes.mute.setAttribute('aria-label', muteName);
		nodes.mute.title = muteName + ' (m)';
		this.area.classList.toggle('is-muted', muted);
		const announcements = {
			play: ppString('vpPlaying', 'Playing'),
			pause: ppString('vpPaused', 'Paused'),
			enterpictureinpicture: ppString('vpPipPlaying', 'Playing in picture-in-picture'),
			leavepictureinpicture: ppString('vpPipClosed', 'Picture-in-picture closed'),
		};
		if ('volumechange' === type) this.say(muted ? ppString('vpMuted', 'Muted') : ppString('vpSoundOn', 'Sound on'));
		else if (announcements[type] && !('pause' === type && video.ended)) this.say(announcements[type]);
		if ('loadedmetadata' === type && this.track) this.rebuildTrack();
		if ('play' === type || 'loadedmetadata' === type) this.placeCues();
		if (paused) this.wake(); else if ('play' === type) this.sleepSoon();
	}

	click(event) {
		const button = event.target.closest('[data-vp], [data-rate]');
		if (button) { this.press(button); return; }
		if (event.target !== this.video) return;
		if (Date.now() - (this.closedMenuAt || 0) < 500) return;
		if ('touch' === this.pointerType) { this.tap(); return; }
		// In the browser's own fullscreen player its controls play and pause on a click; toggling
		// here too would undo it.
		if (this.isFullscreen()) return;
		this.view.toggle();
	}

	/** Whether the video itself is in the browser's fullscreen player. */
	isFullscreen() {
		return this.video.getRootNode().fullscreenElement === this.video;
	}

	/**
	 * Touch: a tap on the picture shows or hides the controls and never plays or pauses; the large
	 * button in the middle does. In the browser's own fullscreen player taps are the browser's.
	 */
	tap() {
		if (this.isFullscreen()) return;
		if (this.idleAtDown || this.video.paused) { this.wake(); return; }
		clearTimeout(this.idleTimer);
		this.area.classList.add('is-idle');
		this.placeCues();
	}

	press(button) {
		const { view, video } = this;
		if (button.dataset.rate) {
			view.setPlaybackRate(Number(button.dataset.rate));
			this.menu(false);
			this.nodes.rate.focus();
			return;
		}
		switch (button.dataset.vp) {
			case 'play': case 'toggle': case 'center': view.toggle(); break;
			case 'back': view.skip(-10); break;
			case 'forward': view.skip(30); break;
			case 'speed': this.menu(this.nodes.rates.hidden); break;
			case 'captions':
				view.toggleCaptions();
				this.say(view.captions().on ? ppString('vpCaptionsOn', 'Captions on') : ppString('vpCaptionsOff', 'Captions off'));
				break;
			case 'mute': video.muted = !video.muted; break;
			case 'pip': this.pictureInPicture(); break;
			case 'fullscreen': view.fullscreen(video); break;
			case 'minimize': view.minimizeVideo(); break;
			case 'replay': video.currentTime = 0; view.toggle(); break;
			case 'next': view.playNext(); break;
			case 'pip-back': this.pictureInPicture(); break;
			case 'close': view.closeVideo(); break;
		}
		this.wake();
	}

	keys(event) {
		if (event.altKey || event.ctrlKey || event.metaKey) return;
		if ('Escape' === event.key && !this.nodes.rates.hidden) { event.stopPropagation(); event.preventDefault(); this.menu(false); this.nodes.rate.focus(); return; }
		const onButton = event.target.closest && event.target.closest('button, input');
		const actions = { k: 'toggle', j: 'back', l: 'forward', f: 'fullscreen', c: 'captions', m: 'mute' };
		let action = actions[String(event.key).toLowerCase()];
		if (' ' === event.key && !onButton) action = 'toggle';
		if (!action || ('captions' === action && this.nodes.captions.hidden)) return;
		event.preventDefault();
		this.press(this.area.querySelector('[data-vp="' + action + '"]'));
	}

	menu(open) {
		this.nodes.rates.hidden = !open;
		this.nodes.rate.setAttribute('aria-expanded', String(open));
		if (open) {
			const current = this.video.playbackRate;
			this.nodes.rates.querySelectorAll('[data-rate]').forEach((item) => item.setAttribute('aria-current', String(Number(item.dataset.rate) === current)));
			const active = this.nodes.rates.querySelector('[aria-current="true"]');
			if (active) active.focus();
		}
	}

	pictureInPicture() {
		const video = this.video;
		const failed = () => this.say(ppString('vpPipFailed', 'Picture-in-picture is not available.'));
		try {
			let request = null;
			if (document.pictureInPictureElement) request = document.exitPictureInPicture();
			else if (video.requestPictureInPicture) request = video.requestPictureInPicture();
			else if (video.webkitSetPresentationMode) video.webkitSetPresentationMode('picture-in-picture' === video.webkitPresentationMode ? 'inline' : 'picture-in-picture');
			if (request && request.catch) request.catch(failed);
		} catch (e) {
			failed();
		}
	}

	showEnd() {
		const { video, view, nodes } = this;
		if (!video.ended || view.media() !== video || view.continuesAfterEnd()) return;
		const next = view.nextEpisode();
		nodes.next.hidden = !next;
		nodes.nextLabel.textContent = next ? next.title : '';
		nodes.next.setAttribute('aria-label', next ? ppString('vpNextEpisode', 'Next episode: %s').replace('%s', next.title) : '');
		// The next episode's artwork, when it has its own.
		if (next && next.image) nodes.nextImage.src = next.image;
		else nodes.nextImage.removeAttribute('src');
		nodes.nextImage.hidden = !(next && next.image);
		// Focus in the player would stay on a control under the end screen (the controls hide
		// with it): it moves to Replay. Said, since "Paused" is not (render()).
		const hadFocus = this.area.contains(document.activeElement);
		nodes.end.hidden = false;
		if (hadFocus) this.area.querySelector('[data-vp="replay"]').focus({ preventScroll: true });
		this.say(ppString('vpEnded', 'Episode ended'));
		this.wake();
	}

	/** The time under the pointer, before seeking. */
	tip(event) {
		const { seek, tip } = this.nodes;
		const duration = Number(seek.max);
		if (!duration || 'touch' === event.pointerType) return;
		const box = seek.getBoundingClientRect();
		const ratio = Math.min(1, Math.max(0, (event.clientX - box.left) / box.width));
		// Right to left, the bar starts at its right end.
		const rtl = 'rtl' === getComputedStyle(seek).direction;
		tip.textContent = this.view.formatTime((rtl ? 1 - ratio : ratio) * duration);
		tip.style.left = (ratio * 100) + '%';
		tip.hidden = false;
	}

	/** Captions while watching: a <track> the browser draws, also in fullscreen and picture-in-picture. */
	syncTrack(captions) {
		const file = captions.file;
		const want = captions.available && captions.on && !!file;
		if (want && (!this.track || this.track.file !== file)) this.setTrack(file, captions.cues);
		if (this.track) this.track.element.track.mode = want ? 'showing' : 'disabled';
	}

	setTrack(file, cues) {
		if (this.track) { this.track.element.remove(); URL.revokeObjectURL(this.track.url); this.track = null; }
		if (!file) return;
		const element = document.createElement('track');
		const url = URL.createObjectURL(new Blob([toVtt(cues)], { type: 'text/vtt' }));
		element.kind = 'captions';
		element.label = ppString('vpCaptions', 'Captions');
		if (file.language) element.srclang = file.language;
		element.src = url;
		this.video.append(element);
		element.track.mode = 'showing';
		this.track = { element, url, file };
		this.cueLine = null;
		element.addEventListener('load', () => this.placeCues(), { once: true });
	}

	/**
	 * hls.js empties every text track of the video when it loads a stream (timeline-controller
	 * _cleanTracks). Captions loaded before that, while listening, would stay empty.
	 */
	rebuildTrack() {
		this.setTrack(null);
		this.syncTrack(this.view.captions());
	}

	wake() {
		this.area.classList.remove('is-idle');
		this.placeCues();
		this.sleepSoon();
	}

	/**
	 * Captions clear of the controls; browsers draw them at the very bottom, under the controls.
	 * - Chrome and Safari: the browser's own caption box slides up by the controls' height while
	 *   they show, and back when they hide (--pp-vp-cue-lift, podcast-player-video.scss).
	 * - Others (Firefox): no such hook, and moving cues there redraws them with a jolt, so the
	 *   cues sit just above the controls all the time: their bottom edge at an exact percentage
	 *   of the height (WebVTT line), updated only when it changes. 'center', not 'end': Firefox
	 *   has the two swapped (vtt.sys.mjs moves 'center' by the whole box and 'end' by half of it).
	 *   On touch screens the controls cover a third of a small picture: there the cues move above
	 *   them only while they show, and otherwise keep the browser's own place.
	 */
	placeCues() {
		// The controls' visible part: from the first control down, the seek bar or Pro's chapters
		// button over it (above that is only the gradient).
		const top = Array.from(this.area.querySelector('.pp-vp__controls').children).find((node) => node.offsetHeight);
		const clear = top ? this.area.getBoundingClientRect().bottom - top.getBoundingClientRect().top : 0;
		const showing = this.played && !this.area.classList.contains('is-idle');
		this.area.style.setProperty('--pp-vp-cue-lift', (showing && clear > 0 ? Math.round(clear + 6) : 0) + 'px');
		const track = this.track ? this.track.element.track : null;
		const height = this.video.clientHeight;
		if (!track || !track.cues || !track.cues.length || WEBKIT_CUES || !height || clear <= 0) return;
		const line = TOUCH_SCREEN && !showing ? 'auto' : Math.round(Math.max(40, (1 - (clear + 6) / height) * 100));
		if (line === this.cueLine) return;
		this.cueLine = line;
		Array.from(track.cues).forEach((cue) => { cue.snapToLines = 'auto' === line; cue.line = line; cue.lineAlign = 'auto' === line ? 'start' : 'center'; });
	}

	sleepSoon(delay = IDLE_MS) {
		clearTimeout(this.idleTimer);
		this.idleTimer = setTimeout(() => {
			// Never hide while paused, while a menu (speed, Pro's chapters) is open, or while a control
			// has keyboard focus.
			if (this.video.paused || this.area.querySelector(':focus-visible, [aria-expanded="true"]')) return;
			this.area.classList.add('is-idle');
			this.placeCues();
		}, delay);
	}

	say(text) {
		this.nodes.announce.textContent = '';
		requestAnimationFrame(() => { this.nodes.announce.textContent = text; });
	}

	destroy() {
		clearTimeout(this.idleTimer);
		this.setTrack(null);
	}
}

function pictureInPictureSupported(video) {
	if (document.pictureInPictureEnabled && !video.disablePictureInPicture) return true;
	return 'function' === typeof video.webkitSupportsPresentationMode && video.webkitSupportsPresentationMode('picture-in-picture');
}

/** The controls, without any text: names and labels are set afterwards (label(), render()). */
function markup() {
	const button = (action, content, extra = '') => '<button type="button" class="pp-vp__button" data-vp="' + action + '"' + extra + '>' + content + '</button>';
	return '<div class="pp-vp__top">'
			+ '<span class="pp-vp__title"></span>'
			+ button('minimize', icon('minimize'))
			+ button('close', icon('close'))
		+ '</div>'
		+ '<button type="button" class="pp-vp__start" data-vp="play"><span class="pp-vp__circle">' + icon('play') + '</span><span class="pp-vp__length"></span></button>'
		+ '<span class="pp-vp__spinner" aria-hidden="true"></span>'
		// When a video ends and nothing follows by itself: a large Replay button, and the next
		// episode as a card (its artwork and title).
		+ '<div class="pp-vp__end" hidden>'
			+ '<button type="button" class="pp-vp__replay" data-vp="replay"><span class="pp-vp__replay-circle">' + icon('replay') + '</span><span class="pp-vp__replay-label"></span></button>'
			+ '<button type="button" class="pp-vp__next" data-vp="next"><img class="pp-vp__next-image" alt="" hidden>'
				+ '<span class="pp-vp__next-text"><span class="pp-vp__next-kicker"></span><span class="pp-vp__next-label"></span></span></button>'
		+ '</div>'
		// While the picture is in the browser's own window.
		+ '<div class="pp-vp__pip-note" hidden><p></p><button type="button" class="pp-vp__end-button" data-vp="pip-back">' + icon('pip') + '<span></span></button></div>'
		// Touch: Play/Pause in the middle of the picture, with the controls.
		+ '<button type="button" class="pp-vp__center" data-vp="center">' + icon('play') + icon('pause') + '</button>'
		+ '<div class="pp-vp__controls">'
			+ '<div class="pp-vp__rail"><input type="range" class="pp-vp__seek" min="0" max="0" step="1" value="0"><span class="pp-vp__tip" aria-hidden="true" hidden></span></div>'
			+ '<div class="pp-vp__row">'
				+ button('toggle', icon('play') + icon('pause'))
				+ button('back', icon('back'))
				+ button('forward', icon('forward'))
				+ '<span class="pp-vp__time"><span class="pp-vp__current">00:00</span> / <span class="pp-vp__duration">00:00</span></span>'
				+ '<span class="pp-vp__space"></span>'
				+ '<div class="pp-vp__speed">' + button('speed', '1x', ' aria-expanded="false"')
					+ '<ul class="pp-vp__rates" hidden>' + RATES.map((rate) => '<li><button type="button" data-rate="' + rate + '">' + rate + 'x</button></li>').join('') + '</ul></div>'
				+ button('captions', '<span class="pp-vp__cc">CC</span>', ' aria-pressed="false"')
				+ button('mute', icon('volume') + icon('mute'))
				+ button('pip', icon('pip'))
				+ button('fullscreen', icon('fullscreen'))
			+ '</div>'
		+ '</div>'
		+ '<span class="pp-vp__announce" role="status"></span>';
}
