import props from './variables';
import { ppString } from './a11y';
import ppHooks from './hooks';

/**
 * Video podcasting (8.5.0): the page side of the video player, for players with video
 * (`has-video`).
 *
 * - The video area: the engine's <video> (mediaelem.js) moves into a `.pp-video` area. Default,
 *   Legacy and Modern show it above the player, outside `.pp-podcast__single`, so docking the
 *   player in the bottom bar on scrolling away leaves the picture where it is.
 * - While an episode is watched, the area shows and the player gets `pp-watching`: the audio
 *   controls under the picture then show only the episode's titles.
 * - The video player's controls (video.build.js and podcast-player-video.css) load the first
 *   time an episode is watched, so audio-only players never download them. If they can't load,
 *   the browser's own controls stand in.
 * - List and Grid watch in a window (a modal <dialog>) that holds only the video player; its top
 *   row has the title, Minimize and Close. Close (also Escape or a click outside) stops the
 *   video and removes the bottom bar; Minimize switches to the episode's audio at the same moment
 *   and the bar plays on. The bar is hidden while the window is open.
 * - The bottom bar's camera button, right after Play/Pause: "Watch video" while listening to an
 *   episode with video, "Back to video" while watching or after Minimize.
 * - Listen / Watch: two icon buttons at the right of the title row (Default, Legacy, Modern), for
 *   episodes with both. Switching keeps the position and whether it was playing; the choice
 *   applies to every episode of the player for the page visit (props[id].mediaChoice; nothing is
 *   stored on the visitor's device). "Watch video" in the bar counts as the choice too.
 * - When a video can't load and the audio takes over, a toast says so.
 * - Pro's episode chapters sit in the video's controls: the action `podcast_player_video_player`
 *   gives Pro the video player once its controls exist (8.5.1; also playManager.videoPlayer).
 * - Captions over the video come from Pro's timed transcripts (pp-pro transcripts.js), through
 *   three hooks: the filter `podcast_player_video_captions` (on/off and the cues), the action
 *   `podcast_player_video_captions_toggle`, and Pro's `podcast_player_captions_changed`. The
 *   video's CC button and the bar's share one on/off state. Without Pro there is no CC button.
 *
 * The video player calls back into this object (see video-player.js#attachVideoPlayer).
 *
 * Ported from: universal-pp/packages/player/src/player.js#createVideo, #showVideo, #fullscreen
 */
class VideoView {

	/**
	 * Shared loading of the video player's script and stylesheet.
	 */
	static loading = null;

	/**
	 * The page's one toast element and its timer.
	 */
	static toastNode = null;
	static toastTimer = null;

	/**
	 * Open video windows (the page doesn't scroll behind them) and the page's own styles.
	 */
	static scrollLocks = 0;
	static savedPageStyle = null;

	/**
	 * @param {string} id      Podcast player ID.
	 * @param {Object} manager The player's Podcast controller (podcast.js).
	 */
	constructor(id, manager) {
		this.id = id;
		this.podcast = props[id].podcast;
		this.mediaObj = props[id].mediaObj;
		this.singleWrap = props[id].singleWrap;
		this.playManager = manager.playManager;
		this.mediaManager = manager.mediaManager;
		this.modalObj = props[id].modal || null;
		this.area = null;
		this.ui = null;
		this.dialog = null;
		this.listeners = [];
		this.destroyed = false;
		// How the window closed: 'stop' (Close, Escape, outside), 'minimize' or 'keep'.
		this.closing = null;
		this.trigger = null;
		this.minimized = false;
		this.locked = false;
		props[id].videoView = this;

		this.engineChanged = this.changed.bind(this);
		this.fellBack = this.fallback.bind(this);
		this.playStateChanged = () => this.updateBackToVideo();
		this.mediaObj.watchEngine(this.engineChanged);
		this.mediaObj.on('fallback', this.fellBack);
		this.mediaObj.on('play', this.playStateChanged);
		this.mediaObj.on('pause', this.playStateChanged);
		// Pro's captions changed (loaded, turned on or off from the bar): the CC button and track follow.
		ppHooks.addAction('podcast_player_captions_changed', (instance) => {
			if (!this.destroyed && this.ui && instance === this.playManager) this.ui.refresh();
		});
		this.addBackToVideo();
		this.addMediaSwitch();
		// The bottom bar opens and closes in modal.js: the camera button follows it.
		if (this.modalObj && this.modalObj.modal && 'undefined' !== typeof MutationObserver) {
			this.modalWatch = new MutationObserver(() => this.updateBackToVideo());
			this.modalWatch.observe(this.modalObj.modal[0], { attributes: true, attributeFilter: ['class'] });
		}
		// The first episode may already be loaded (play.js#loadFirstEpisode).
		if (this.mediaObj.video) this.adopt(this.mediaObj.video);
		this.update();
	}

	changed(type, detail) {
		if (this.destroyed) return;
		if ('video' === type) this.adopt(detail);
		if ('episode' === type) this.minimized = false;
		this.update();
	}

	/** Move the engine's new <video> into the video area. */
	adopt(video) {
		if (this.area || !video) return;
		const area = document.createElement('div');
		area.className = 'pp-video';
		area.hidden = true;
		area.appendChild(video);
		this.area = area;
		this.place();
		// In picture-in-picture the video is in the browser's own window: the page's window is
		// minimized, the sound and controls stay in the bottom bar. Back from picture-in-picture,
		// the window opens again (List and Grid; see backFromPip).
		this.on(video, 'enterpictureinpicture', () => {
			if (this.dialog && this.dialog.open) this.minimizeVideo({ keepVideo: true });
			this.updateBackToVideo();
		});
		this.on(video, 'leavepictureinpicture', () => {
			this.updateBackToVideo();
			// One task later: the video player has shown its controls again, so focus can go to
			// Play/Pause.
			setTimeout(() => { if (this.backFromPip(video)) this.openVideo(); }, 0);
		});
	}

	/**
	 * Back from picture-in-picture (List and Grid): whether the window opens again. Chrome, Edge,
	 * Firefox and Safari on a Mac pause only for the small window's ×. Safari on iPhone and iPad
	 * pauses for its return button too, so there the window opens paused, unless the page is
	 * hidden (× pressed from another app). Not when the episode ended or changed, or the bottom
	 * bar was closed meanwhile.
	 */
	backFromPip(video) {
		if (this.destroyed || !this.isPostview() || this.mediaObj.media !== video || video.ended) return false;
		if (!this.modalObj || this.modalObj.mediaObj !== this.mediaObj) return false;
		if (!video.paused) return true;
		// Only Apple's engine has webkitPresentationMode; a Mac has no touch points.
		return 'webkitPresentationMode' in video && navigator.maxTouchPoints > 0 && 'visible' === document.visibilityState;
	}

	isPostview() {
		return this.podcast.hasClass('postview');
	}

	/**
	 * Default, Legacy and Modern: above the player. List and Grid: in the video window.
	 * While the player sits in the bottom bar, its placeholder holds its place on the page
	 * (modal.js#create): the bar empties itself when it closes, with anything put in it.
	 */
	place() {
		if (!this.area) return;
		if (this.isPostview()) {
			this.ensureDialog().appendChild(this.area);
			return;
		}
		const home = this.podcast.find('#pp-modal-placeholder');
		(home.length ? home : this.singleWrap).first().before(this.area);
	}

	/** List and Grid: the video window, inside the player (a modal dialog shows in the top layer). */
	ensureDialog() {
		if (this.dialog) return this.dialog;
		const dialog = document.createElement('dialog');
		dialog.className = 'pp-video-dialog';
		this.podcast[0].appendChild(dialog);
		this.dialog = dialog;
		// Escape (the dialog's own cancel) closes it like Close; so does a click outside it.
		this.on(dialog, 'close', () => this.videoClosed());
		this.on(dialog, 'click', (event) => { if (event.target === dialog) this.closeVideo(); });
		return dialog;
	}

	/** Listening or watching, for an episode's media (play.js#kindOf). */
	kindFor(media) {
		return this.playManager.kindOf(media);
	}

	/**
	 * Listen / Watch: the same episode, at the same moment, playing on if it was playing.
	 * `remember` makes it the player's choice for the page visit.
	 *
	 * Ported from: universal-pp/packages/player/src/player.js#switchTo
	 */
	switchTo(kind, { remember = true } = {}) {
		const media = this.currentMedia();
		if (!media || !media.audio || !media.video) return;
		if (remember) props[this.id].mediaChoice = kind;
		if (kind === (this.watching() ? 'video' : 'audio')) {
			this.updateMediaSwitch();
			return;
		}
		this.minimized = false;
		const top = this.switchTop();
		if (!this.mediaObj.switchKind(media, kind)) return;
		if ('audio' === kind && this.dialog && this.dialog.open) {
			this.closing = 'keep';
			this.dialog.close();
		}
		this.update();
		this.holdPlace(top);
		this.announce('video' === kind
			? ppString('vpWatching', 'Watching the video.')
			: ppString('vpListening', 'Listening to the audio.'));
		if ('video' !== kind) return;
		if (this.isPostview()) this.openVideo();
		else if (this.inBar()) this.podcast[0].scrollIntoView({ block: 'start', behavior: 'smooth' });
	}

	/** Where the Listen / Watch switch is on the screen, for a player in its place on the page. */
	switchTop() {
		if (!this.mediaSwitch || this.mediaSwitch.hidden || this.inBar()) return null;
		return this.mediaSwitch.getBoundingClientRect().top;
	}

	/**
	 * Watching and listening have different heights, so the page would move under the visitor and
	 * could take the player off the screen. The switch stays where it was pressed; a video that
	 * isn't in view there (also behind a site's fixed header) comes to the middle.
	 */
	holdPlace(top) {
		if (null === top) return;
		window.scrollBy({ top: this.mediaSwitch.getBoundingClientRect().top - top, behavior: 'instant' });
		if (!this.watching() || !this.area) return;
		const { left, width, top: start, bottom: end } = this.area.getBoundingClientRect();
		const seen = [start + 1, end - 1].every((y) => {
			const node = document.elementFromPoint(left + width / 2, y);
			return !!node && this.podcast[0].contains(node);
		});
		if (seen) return;
		const still = 'undefined' !== typeof matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
		this.area.scrollIntoView({ block: 'center', behavior: still ? 'instant' : 'smooth' });
	}

	/** Whether the player sits in the bottom bar now. */
	inBar() {
		const modal = this.modalObj ? this.modalObj.modal : null;
		return !!modal && modal.hasClass('pp-modal-open') && modal.hasClass('inline-view') && modal[0].contains(this.singleWrap[0]);
	}

	/**
	 * The Listen / Watch switch at the right of the title row: Default, Legacy and Modern, for
	 * episodes with both (List and Grid use the window and the bar's camera button).
	 */
	addMediaSwitch() {
		if (this.isPostview()) return;
		const controls = jQuery(this.mediaObj.controls);
		const row = controls.find('.ppjs__head-content').first().length
			? controls.find('.ppjs__head-content').first()
			: controls.find('.ppjs__head-container').first();
		if (!row.length) return;
		const group = document.createElement('div');
		group.className = 'pp-media-switch';
		group.setAttribute('role', 'group');
		group.setAttribute('aria-label', ppString('vpWatchOrListen', 'Watch or listen'));
		group.hidden = true;
		[['video', 'pp-video', ppString('vpWatch', 'Watch')], ['audio', 'pp-listen', ppString('vpListen', 'Listen')]].forEach(([kind, icon, label]) => {
			const button = document.createElement('button');
			button.type = 'button';
			button.dataset.mediaKind = kind;
			button.setAttribute('aria-pressed', 'false');
			button.setAttribute('aria-label', label);
			button.title = label;
			button.innerHTML = VideoView.icon(icon);
			group.appendChild(button);
			this.on(button, 'click', () => this.switchTo(kind));
		});
		row[0].classList.add('has-media-switch');
		row[0].appendChild(group);
		this.mediaSwitch = group;
		// Said to screen readers when the switch changes.
		const status = document.createElement('span');
		status.className = 'ppjs__offscreen';
		status.setAttribute('role', 'status');
		row[0].appendChild(status);
		this.statusNode = status;
	}

	updateMediaSwitch() {
		const group = this.mediaSwitch;
		if (!group) return;
		const media = this.currentMedia();
		group.hidden = !(media && media.audio && media.video);
		const kind = this.watching() ? 'video' : 'audio';
		group.querySelectorAll('[data-media-kind]').forEach((button) => button.setAttribute('aria-pressed', String(button.dataset.mediaKind === kind)));
	}

	announce(text) {
		if (!this.statusNode) return;
		this.statusNode.textContent = '';
		requestAnimationFrame(() => { this.statusNode.textContent = text; });
	}

	/** Whether a list entry's episode plays as video (play.js, List and Grid). */
	watches(item) {
		if (!this.isPostview() || !item || !item.length) return false;
		const id = item.attr('id') || item.attr('data-pid');
		const data = props.podcastPlayerData;
		const details = item.hasClass('episode-list__search-entry')
			? (data.search || {})[id]
			: (data[this.id] || {})[id];
		const media = details ? this.playManager.mediaOf(details) : null;
		return !!media && !!media.video && 'video' === this.kindFor(media);
	}

	/** An episode started in the bottom bar (play.js#playModal): watched, it opens the window. */
	started() {
		if (this.isPostview() && this.watching()) this.openVideo();
	}

	/** The window with only the video player; focus goes to it, and comes back on closing. */
	openVideo() {
		if (!this.area) return;
		const dialog = this.ensureDialog();
		if (dialog.open) return;
		this.minimized = false;
		this.trigger = document.activeElement;
		const episode = this.episode();
		dialog.setAttribute('aria-label', ppString('vpVideoTitle', 'Video: %s').replace('%s', episode ? episode.title : ''));
		dialog.showModal();
		this.lockScroll(true);
		this.hideBar(true);
		if (this.ui) {
			this.ui.refresh();
			this.ui.focusControl();
		} else {
			this.area.focus({ preventScroll: true });
		}
		this.updateBackToVideo();
	}

	/** Close (×, Escape, a click outside): the video stops, keeps its position, and no bar shows. */
	closeVideo() {
		this.closing = 'stop';
		if (this.dialog && this.dialog.open) this.dialog.close();
		else this.videoClosed();
	}

	/**
	 * Minimize: the window closes and the episode plays on in the bottom bar. With an audio file,
	 * it switches to it at the same moment (far less data, and it keeps playing with the screen
	 * locked); the video stays loaded, so "Back to video" resumes it at once. Video-only episodes,
	 * and picture-in-picture, keep the video.
	 */
	minimizeVideo({ keepVideo = false } = {}) {
		this.closing = 'minimize';
		if (this.dialog && this.dialog.open) this.dialog.close();
		const media = this.currentMedia();
		if (keepVideo || !media || !media.audio || !this.watching()) return;
		if (this.mediaObj.switchKind(media, 'audio')) {
			this.minimized = true;
			this.update();
		}
	}

	/** The window closed: stopped (the default, also Escape), minimized, or kept playing. */
	videoClosed() {
		this.lockScroll(false);
		this.hideBar(false);
		const how = this.closing || 'stop';
		this.closing = null;
		if ('stop' === how) {
			// No bottom bar after Close (modal.js#modalClose also pauses).
			if (this.modalObj && this.modalObj.mediaObj === this.mediaObj) this.modalObj.modalClose();
			else if (this.media()) this.media().pause();
		}
		const trigger = this.trigger;
		this.trigger = null;
		if (trigger && trigger.isConnected && 'function' === typeof trigger.focus) trigger.focus({ preventScroll: true });
		// Opened from the bottom bar, which Close removes: focus goes to the episode in the list.
		if (!trigger || document.activeElement !== trigger) {
			const item = this.playManager.listItem;
			const link = item && item.length ? item.find('.pod-entry__title a, a, button').filter(':visible').first() : null;
			if (link && link.length) link[0].focus({ preventScroll: true });
		}
		this.updateBackToVideo();
	}

	/** The episode's media, for Listen / Watch. */
	currentMedia() {
		const details = this.playManager.currentDetails;
		return details ? this.playManager.mediaOf(details) : null;
	}

	/**
	 * From the bottom bar back to the video: the window again (List and Grid), or the player on
	 * the page (Default, Legacy, Modern). While listening to an episode with video, it switches
	 * to watching first.
	 */
	backToVideo() {
		if (!this.watching()) {
			const media = this.currentMedia();
			if (!media || !media.video) return;
			// "Watch video" is the visitor's choice; "Back to video" after Minimize isn't.
			this.switchTo('video', { remember: !this.minimized });
			return;
		}
		if (document.pictureInPictureElement && document.exitPictureInPicture) {
			document.exitPictureInPicture().catch(() => {});
			return;
		}
		if (this.isPostview()) this.openVideo();
		else this.podcast[0].scrollIntoView({ block: 'start', behavior: 'smooth' });
	}

	/** The bottom bar's camera button, right after Play/Pause (only players with video have it). */
	addBackToVideo() {
		const controls = jQuery(this.mediaObj.controls);
		const play = controls.find('.ppjs__playpause-button').first();
		if (!play.length) return;
		const wrapper = document.createElement('div');
		wrapper.className = 'ppjs__button ppjs__back-video-button';
		wrapper.hidden = true;
		const button = document.createElement('button');
		button.type = 'button';
		button.innerHTML = this.cameraIcon();
		wrapper.appendChild(button);
		play[0].insertAdjacentElement('afterend', wrapper);
		this.backButton = button;
		this.on(button, 'click', () => this.backToVideo());
	}

	cameraIcon() {
		return VideoView.icon('pp-video');
	}

	/** An icon from the page's icon set, or its Tabler drawing when the page has none. */
	static icon(name) {
		const stroke = '<path fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="';
		const drawings = {
			'pp-video': stroke + 'm15 10l4.553-2.276A1 1 0 0 1 21 8.618v6.764a1 1 0 0 1-1.447.894L15 14zM3 8a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
			'pp-listen': stroke + 'M4 15a2 2 0 0 1 2-2h1a2 2 0 0 1 2 2v3a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2zm11 0a2 2 0 0 1 2-2h1a2 2 0 0 1 2 2v3a2 2 0 0 1-2 2h-1a2 2 0 0 1-2-2zM4 15v-3a8 8 0 0 1 16 0v3"/>',
		};
		const inner = document.getElementById('icon-' + name)
			? '<use href="#icon-' + name + '" xlink:href="#icon-' + name + '"></use>'
			: drawings[name];
		return '<svg class="icon icon-' + name + '" aria-hidden="true" role="img" focusable="false" viewBox="0 0 24 24">' + inner + '</svg>';
	}

	/** In the bottom bar only, for an episode with video, and not while the window is open. */
	updateBackToVideo() {
		const button = this.backButton;
		if (!button) return;
		const inBar = !!this.modalObj && !!this.modalObj.modal
			&& this.modalObj.modal.hasClass('pp-modal-open') && this.modalObj.modal.hasClass('inline-view')
			&& this.modalObj.modal[0].contains(button);
		const media = this.currentMedia();
		const watching = this.watching();
		const both = !!media && !!media.audio && !!media.video;
		button.parentElement.hidden = !inBar || !!(this.dialog && this.dialog.open) || !(watching || both);
		const label = watching || this.minimized
			? ppString('vpBackToVideo', 'Back to video')
			: ppString('vpWatchVideo', 'Watch video');
		button.setAttribute('aria-label', label);
		button.title = label;
	}

	/** The bottom bar hides while the window is open (it is behind the window anyway). */
	hideBar(hide) {
		if (!this.modalObj || !this.modalObj.modal) return;
		this.modalObj.modal.toggleClass('pp-video-open', hide);
	}

	/** One lock per window, so a window closing twice can't unlock another's. */
	lockScroll(on) {
		if (on === this.locked) return;
		this.locked = on;
		const html = document.documentElement;
		if (on) {
			if (VideoView.scrollLocks++ > 0) return;
			VideoView.savedPageStyle = { overflow: html.style.overflow, gutter: html.style.scrollbarGutter };
			// Keep the scrollbar's space, so the page doesn't shift sideways when it disappears.
			if (window.innerWidth > html.clientWidth) html.style.scrollbarGutter = 'stable';
			html.style.overflow = 'hidden';
		} else if (VideoView.scrollLocks > 0 && 0 === --VideoView.scrollLocks) {
			html.style.overflow = VideoView.savedPageStyle.overflow;
			html.style.scrollbarGutter = VideoView.savedPageStyle.gutter;
		}
	}

	/** Whether the episode in the player is being watched. */
	watching() {
		const media = this.mediaObj.media;
		return !!media && media === this.mediaObj.video;
	}

	update() {
		const watching = this.watching();
		this.podcast.toggleClass('pp-watching', watching);
		// Listening to an episode with video: there may be no video area yet.
		this.updateBackToVideo();
		this.updateMediaSwitch();
		if (!this.area) return;
		this.area.hidden = !watching;
		// The poster's blurred backdrop; the URL comes from the feed, so quotes are escaped.
		const image = watching ? this.mediaObj.poster : '';
		this.area.style.setProperty('--pp-poster', image ? 'url("' + image.replace(/["\\\n]/g, encodeURIComponent) + '")' : 'none');
		if (watching) this.loadPlayer();
		if (this.ui) this.ui.refresh();
	}

	/** The video player's controls, the first time an episode is watched. */
	loadPlayer() {
		if (this.ui || this.requested) return;
		this.requested = true;
		const video = this.mediaObj.video;
		VideoView.load().then(() => {
			if (this.destroyed || !this.area) return;
			this.ui = window.podcastPlayerVideo.attachVideoPlayer(this, this.area, video);
			// Pro adds the chapters to the video's controls.
			this.playManager.videoPlayer = this.ui;
			ppHooks.doAction('podcast_player_video_player', this.playManager, this.ui);
			// A window that opened before the controls loaded: focus moves into them now.
			if (this.dialog && this.dialog.open && this.dialog.contains(document.activeElement)) this.ui.focusControl();
		}).catch(() => {
			if (!this.destroyed) video.controls = true;
		});
	}

	static load() {
		if (window.podcastPlayerVideo) return Promise.resolve();
		if (VideoView.loading) return VideoView.loading;
		const settings = window.ppmejsSettings || {};
		if (!settings.videoSrc) return Promise.reject(new Error('Video player URL is not available.'));
		// The stylesheet first, so the controls never show unstyled; a stylesheet that fails
		// doesn't stop them.
		const style = new Promise((resolve) => {
			if (!settings.videoCss || document.querySelector('link[data-podcast-player-video]')) return resolve();
			const link = document.createElement('link');
			link.rel = 'stylesheet';
			link.href = settings.videoCss;
			link.dataset.podcastPlayerVideo = '1';
			link.onload = () => resolve();
			link.onerror = () => resolve();
			document.head.appendChild(link);
		});
		const script = new Promise((resolve, reject) => {
			const node = document.createElement('script');
			node.src = settings.videoSrc;
			node.async = true;
			node.dataset.podcastPlayerVideo = '1';
			node.onload = () => (window.podcastPlayerVideo ? resolve() : reject(new Error('Video player did not load.')));
			node.onerror = reject;
			document.head.appendChild(node);
		});
		VideoView.loading = Promise.all([style, script]).catch((error) => {
			VideoView.loading = null;
			throw error;
		});
		return VideoView.loading;
	}

	/** The video failed and the audio took over. */
	fallback(event) {
		if (!event.detail || 'audio' !== event.detail.to) return;
		// The window closes and the bottom bar plays on.
		if (this.dialog && this.dialog.open) {
			this.closing = 'keep';
			this.dialog.close();
		}
		VideoView.toast(ppString('vpFallback', 'This video could not load. Playing the audio instead.'));
	}

	/**
	 * A short message that slides down from the top of the screen and hides itself; nothing in
	 * the page moves. In the top layer (a manual popover) where supported, so it also shows above
	 * a window; else a fixed box at the same place.
	 *
	 * Ported from: universal-pp/packages/player/src/player.js#toast
	 */
	static toast(message) {
		let node = VideoView.toastNode;
		if (!node || !node.isConnected) {
			node = document.createElement('div');
			node.className = 'pp-toast';
			node.setAttribute('role', 'status');
			node.setAttribute('popover', 'manual');
			// Without popovers, the hidden attribute shows and hides it.
			if ('function' !== typeof node.showPopover) node.hidden = true;
			document.body.appendChild(node);
			VideoView.toastNode = node;
		}
		clearTimeout(VideoView.toastTimer);
		const popover = 'function' === typeof node.showPopover;
		node.textContent = message;
		if (popover) {
			if (node.matches(':popover-open')) node.hidePopover();
			node.showPopover();
		} else {
			node.hidden = false;
		}
		VideoView.toastTimer = setTimeout(() => {
			if (popover) {
				if (node.matches(':popover-open')) node.hidePopover();
			} else {
				node.hidden = true;
			}
		}, 5000);
	}

	// What the video player asks for (video-player.js).

	on(node, type, handler) {
		node.addEventListener(type, handler);
		this.listeners.push([node, type, handler]);
	}

	media() {
		return this.mediaObj.media;
	}

	formatTime(seconds) {
		return this.mediaObj.formatTime(seconds);
	}

	/** Play and pause go through the player's own Play button, as for audio. */
	toggle() {
		this.playManager.plBtn.first().trigger('click');
	}

	skip(seconds) {
		const media = this.media();
		const duration = isFinite(media.duration) ? media.duration : Infinity;
		const now = isFinite(media.currentTime) ? media.currentTime : 0;
		media.currentTime = Math.max(0, Math.min(now + seconds, duration));
	}

	/** Speed, for the player and its audio controls' speed menu. */
	setPlaybackRate(rate) {
		props[this.id].playRate = rate;
		this.media().playbackRate = rate;
		jQuery(this.mediaObj.controls).find('.ppjs__play-rate-button .pp-rate').text(rate);
		this.mediaManager.markPlayRate(rate);
	}

	/** The browser's own fullscreen player; iOS only has webkitEnterFullscreen on the video. */
	fullscreen(video) {
		if (document.fullscreenElement) {
			if (document.exitFullscreen) document.exitFullscreen().catch(() => {});
			return;
		}
		if (video.requestFullscreen) video.requestFullscreen().catch(() => {});
		else if (video.webkitEnterFullscreen) video.webkitEnterFullscreen();
	}

	/** The episode in the player: its title (as text) and length. */
	episode() {
		const details = this.playManager.currentDetails;
		if (!details) return null;
		// No length rather than "00:00" when the feed gives none.
		const length = /[1-9]/.test(String(details.duration || '')) ? String(details.duration) : '';
		return { title: VideoView.text(details.title), length };
	}

	/**
	 * Captions for the watched video: whether the episode has them, whether they're on, and the
	 * cues ([start, end, text], seconds and plain text) with the file they came from. Pro answers
	 * through the filter; `file` stays the same object while the cues don't change.
	 */
	captions() {
		const none = { available: false, on: false, file: null, cues: [] };
		const captions = ppHooks.applyFilters('podcast_player_video_captions', none, this.playManager);
		return captions && 'object' === typeof captions ? Object.assign({}, none, captions) : none;
	}

	toggleCaptions() {
		ppHooks.doAction('podcast_player_video_captions_toggle', this.playManager);
	}

	/** The episode after this one in the list, for the end screen. */
	nextEpisode() {
		const item = this.playManager.listItem;
		if (!item || !item.length || item.hasClass('episode-list__search-entry')) return null;
		if (this.podcast.is('.single-audio, .single-episode')) return null;
		const next = item.next('.episode-list__entry');
		if (!next.length) return null;
		const data = props.podcastPlayerData[this.id] || {};
		const details = data[next.attr('id') || next.attr('data-pid')];
		return details ? { title: VideoView.text(details.title), image: details.featured || '' } : null;
	}

	playNext() {
		this.playManager.playNextEpisode();
	}

	/** Whether the player goes on by itself when an episode ends (play.js#mediaEnded). */
	continuesAfterEnd() {
		const item = this.playManager.listItem;
		if (!item || !item.length || item.hasClass('episode-list__search-entry')) return false;
		const data = props.podcastPlayerData[this.id] || {};
		const autoplay = data.rdata && data.rdata.autoplay ? data.rdata.autoplay : '';
		if ('disable' === autoplay) return false;
		return ('reverse' === autoplay ? item.prev('.episode-list__entry') : item.next('.episode-list__entry')).length > 0;
	}

	/** Titles in the data are HTML; the video player shows them as text. */
	static text(html) {
		if (!html) return '';
		return new DOMParser().parseFromString(String(html), 'text/html').body.textContent.trim();
	}

	destroy() {
		this.destroyed = true;
		this.listeners.forEach(([node, type, handler]) => node.removeEventListener(type, handler));
		this.listeners = [];
		this.mediaObj.off('fallback', this.fellBack);
		this.mediaObj.off('play', this.playStateChanged);
		this.mediaObj.off('pause', this.playStateChanged);
		if (this.modalWatch) this.modalWatch.disconnect();
		if (this.dialog && this.dialog.open) {
			this.closing = 'keep';
			this.dialog.close();
		}
		this.lockScroll(false);
		if (props[this.id] && props[this.id].videoView === this) delete props[this.id].videoView;
		this.mediaObj.observers = (this.mediaObj.observers || []).filter((fn) => fn !== this.engineChanged);
		if (this.ui) this.ui.destroy();
		this.ui = null;
		this.playManager.videoPlayer = null;
		this.podcast.removeClass('pp-watching');
	}
}

export default VideoView;
