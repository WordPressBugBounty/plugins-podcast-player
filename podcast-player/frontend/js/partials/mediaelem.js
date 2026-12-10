import { audioPlayer, videoPlayer } from "../templates/audioplayer";
import { _$ } from "./pplib";
import { ppString } from "./a11y";
import { playbackPlan, nativeHlsSupported } from "./media-sources";

class MediaElem {
    /**
	 * Wrapper Element ID.
	 */
	id = null;

    /**
	 * Wrapper Element.
	 */
	wrapper = null;

    /**
     * The current audio or video element. Read it through `media`.
     */
    element = null;

    /**
     * Listeners added with on(): they follow the current element (8.5.0).
     */
    listeners = [];

    /**
     * Controls Element.
     */
    controls = null;

    /**
     * Media container element.
     */
    container = null;

    /**
     * Video layers element.
     */
    layers = null;

    /**
     * hls.js instance for HLS playback.
     */
    hls = null;

    /**
     * Active media source URL.
     */
    sourceUrl = '';

    /**
     * Promise that resolves when the current source is attached.
     */
    sourceReady = Promise.resolve();

    /**
     * Whether the current media element is video.
     */
    isVideo = false;

    /**
     * Seek slider element.
     */
    seekSlider = null;

    /**
     * Last aria-valuetext written to the seek slider.
     */
    valueText = null;

    /**
     * Static property to keep track of the currently playing instance.
     */
    static currentlyPlayingInstance = null;

    /**
     * Shared hls.js loading promise.
     */
    static hlsLoading = null;

    /**
     * The server's <audio> element: listening always plays here (8.5.0).
     */
    audio = null;

    /**
     * The <video> element, created the first time an episode is watched.
     */
    video = null;

    /**
     * Video podcasting (8.5.0): the attempts for the current episode, in
     * order (HLS, then the MP4, then the audio; see media-sources.js), and
     * the one in use. Empty while the player uses setSrc().
     */
    plan = [];
    step = 0;
    planKey = '';

    /**
     * An HLS URL waiting for Play: hls.js loads and attaches only then, so
     * nothing is requested before Play.
     */
    pendingHls = '';

    /**
     * The other kind of the same episode, paused but still loaded after a
     * Listen / Watch switch, so switching back resumes from its buffer.
     */
    parked = null;

    /**
     * A position to restore once the element knows its duration.
     */
    resumeAt = null;

    /**
     * Whether Play was asked for (kept across a fallback).
     */
    wantsPlay = false;

    /**
     * The episode artwork, used as the video's poster.
     */
    poster = '';

    /**
     * The server's first source ({ url, type }): single-link players send
     * only a key as the episode's `src`, so their file is known from here.
     */
    initialSource = null;

    /**
     * Functions told about the engine (8.5.0): `video` (the <video> was
     * created), `kind` (listening or watching changed) and `episode` (an
     * episode's media was loaded). See watchEngine().
     */
    observers = [];

    /**
     * Create custom media element for audio/video files.
     *
     * @since 6.7.0
     */
    constructor(id) {
        this.id = id;
        this.media = document.querySelector(`#${id}`);
        if (!this.media || !this.isValidMediaElement(this.media)) return false;
        
        this.wrapper = this.media.parentElement;
        this.isVideo = this.media.tagName === 'VIDEO';
        this.audio = this.isVideo ? null : this.media;
        this.createPlayerMarkup();
        this.attachEvents();
        this.watchElement(this.media);
    }

    /**
     * Engine listeners on each element (not in the on() list): a failed
     * attempt moves to the next one, and a Play that reaches the element
     * directly still attaches a waiting HLS stream.
     */
    watchElement(el) {
        el.addEventListener('error', () => {
            if (el === this.element && this.plan.length) this.tryNext();
        });
        el.addEventListener('loadedmetadata', () => {
            if (el !== this.element || null === this.resumeAt) return;
            const seconds = this.resumeAt;
            this.resumeAt = null;
            if (isFinite(el.duration) && seconds < el.duration) el.currentTime = seconds;
        });
        el.addEventListener('pause', () => {
            if (el === this.element) this.wantsPlay = false;
        });
        el.addEventListener('play', () => {
            if (el !== this.element || !this.pendingHls) return;
            this.attachPendingHls().then(() => {
                if (el === this.element && el.paused) return el.play();
            }).catch(() => {});
        });
    }

    /**
     * The current audio or video element. Always read it here rather than
     * keeping a copy: a player with video swaps between <audio> and <video>.
     *
     * @since 8.5.0 An accessor (was a plain property).
     */
    get media() {
        return this.element;
    }

    /**
     * Replace the element. Listeners added with on() move to the new one.
     */
    set media(el) {
        const previous = this.element;
        if (previous === el) return;
        this.listeners.forEach(({ type, fn, options }) => {
            if (previous) previous.removeEventListener(type, fn, options);
            if (el) el.addEventListener(type, fn, options);
        });
        this.element = el || null;
    }

    /**
     * Listen to media events on whichever element is current.
     *
     * Like addEventListener, the same type, function and capture flag is
     * added only once. The `once` option is not supported.
     *
     * @since 8.5.0
     *
     * @param {string}   type    Event type.
     * @param {Function} fn      Listener.
     * @param {Object|boolean} options addEventListener options.
     */
    on(type, fn, options) {
        const capture = MediaElem.captureOf(options);
        if (this.listeners.some((l) => l.type === type && l.fn === fn && l.capture === capture)) return;
        this.listeners.push({ type, fn, options, capture });
        if (this.element) this.element.addEventListener(type, fn, options);
    }

    /**
     * Stop listening (the counterpart of on()).
     *
     * @since 8.5.0
     */
    off(type, fn, options) {
        const capture = MediaElem.captureOf(options);
        this.listeners = this.listeners.filter((l) => !(l.type === type && l.fn === fn && l.capture === capture));
        if (this.element) this.element.removeEventListener(type, fn, options);
    }

    /**
     * Be told about the engine: fn(type, detail), where type is `video`,
     * `kind` or `episode` (see `observers`).
     *
     * @since 8.5.0
     */
    watchEngine(fn) {
        if (!this.observers) this.observers = [];
        if ('function' === typeof fn && !this.observers.includes(fn)) this.observers.push(fn);
    }

    notify(type, detail) {
        (this.observers || []).forEach((fn) => {
            try { fn(type, detail); } catch (e) { /* one observer can't stop the others */ }
        });
    }

    static captureOf(options) {
        return 'boolean' === typeof options ? options : !!(options && options.capture);
    }

    isValidMediaElement(mediaElement) {
        if (mediaElement.tagName === 'AUDIO' || mediaElement.tagName === 'VIDEO') return true;
        if (mediaElement.tagName === 'MEDIAELEMENTWRAPPER') {
            this.removeMeJs();
            this.media = document.querySelector(`#${this.id}`);
            return !!this.media && (this.media.tagName === 'AUDIO' || this.media.tagName === 'VIDEO');
        }
        return false;
    }

    attachEvents() {
        const seekSlider = this.controls.querySelector('.ppjs__seek-slider');
        const currentTimeContainer = this.controls.querySelector('.ppjs__currenttime');
        const fullscreenButton = this.controls.querySelector('.ppjs__fullscreen-button > button');
        if (!seekSlider || !currentTimeContainer) return;

        const updateCurrentTime = () => {
            if (this.media.readyState > 0) {
                currentTimeContainer.textContent = this.formatTime(seekSlider.value);
                this.updateValueText();
            }
        };
        const seekToTime = () => {
            if (this.media.readyState > 0) {
                this.media.currentTime = seekSlider.value;
            }
        };
        const setCurrentlyPlayingInstance = () => {
            if (MediaElem.currentlyPlayingInstance && MediaElem.currentlyPlayingInstance !== this) {
                MediaElem.currentlyPlayingInstance.media.pause();
            }
            MediaElem.currentlyPlayingInstance = this;
        };
        const updateSlider = () => {
            const { duration, currentTime, buffered } = this.media;
            if (!duration || isNaN(duration)) return;
            const percentPlayed = (currentTime / duration) * 100;

            seekSlider.value = Math.floor(currentTime);
            currentTimeContainer.textContent = this.formatTime(currentTime);
            seekSlider.style.setProperty('--pp-progress-value', `${percentPlayed}%`);
            this.updateValueText();

            if (duration > 0 && buffered.length) {
                const percentBuffered = (buffered.end(buffered.length - 1) / duration) * 100;
                seekSlider.style.setProperty('--buffered-width', `${percentBuffered}%`);
            }
        };
        const showLoading = () => this.toggleLoading(true);
        const hideLoading = () => this.toggleLoading(false);

        if (this.media.readyState > 0) {
            this.displayDuration();
            this.setSliderMax();
        } else {
            this.on('loadedmetadata', () => {
                this.displayDuration();
                this.setSliderMax();
            });
        }

        seekSlider.addEventListener('input', updateCurrentTime);
        seekSlider.addEventListener('change', seekToTime);
        this.on('play', setCurrentlyPlayingInstance);
        this.on('timeupdate', updateSlider);
        this.on('loadedmetadata', hideLoading);
        this.on('canplay', hideLoading);
        this.on('waiting', showLoading);

        if (this.isVideo) {
            this.on('play', () => this.updateVideoLayers());
            this.on('pause', () => this.updateVideoLayers());
            this.on('ended', () => this.updateVideoLayers());
            this.on('timeupdate', () => this.updateVideoLayers());
            this.fullscreenListener = () => this.updateFullscreenState();
            document.addEventListener('fullscreenchange', this.fullscreenListener);
            document.addEventListener('webkitfullscreenchange', this.fullscreenListener);
            if (fullscreenButton) {
                fullscreenButton.addEventListener('click', this.toggleFullscreen.bind(this));
            }
            this.updateVideoLayers();
        }
    }

    /**
     * Create player markup.
     */
    createPlayerMarkup() {
        const markup = _$.template( this.isVideo ? videoPlayer() : audioPlayer(), { id: this.id } );
        this.wrapper.insertAdjacentHTML('beforeend', markup);
        this.container = this.wrapper.querySelector(`#${this.id}-html5`);
        this.layers = this.wrapper.querySelector('.ppjs__layers');
        const mediaContainer = this.wrapper.querySelector(`.ppjs__mediaelement`);
        this.media.controls = false;
        mediaContainer.appendChild(this.media);
        this.controls = this.wrapper.querySelector('.ppjs__controls');
        this.setAccessibleNames();

        const initialSource = this.getSourceElementUrl();
        const initialType = this.getSourceElementType();
        if (initialSource) {
            this.initialSource = { url: initialSource, type: initialType || '' };
            this.setSrc(initialSource, { mimeType: initialType });
        }

        if (this.isVideo) {
            this.setAspectRatio();
            this.setPoster(this.media.getAttribute('poster'));
        }
    }

    /**
     * Name the player controls for assistive technology.
     *
     * Strings are applied with textContent/setAttribute so translations can
     * never inject markup into the player template.
     */
    setAccessibleNames() {
        const wrapper = this.wrapper;
        const label = wrapper.querySelector(`#${this.id}-html5`);
        const heading = label ? label.previousElementSibling : null;
        if (heading && heading.classList.contains('ppjs__offscreen')) {
            heading.textContent = this.isVideo
                ? ppString('videoPlayer', 'Video Player')
                : ppString('audioPlayer', 'Audio Player');
        }

        this.seekSlider = this.controls.querySelector('.ppjs__seek-slider');
        if (this.seekSlider) {
            this.seekSlider.setAttribute('aria-label', ppString('seek', 'Playback position'));
            this.updateValueText();
        }

        // The label lives on the button itself so it survives later
        // replacement of the button contents with icons (media.js).
        const fullscreenButton = this.controls.querySelector('.ppjs__fullscreen-button > button');
        if (fullscreenButton) {
            fullscreenButton.setAttribute('aria-label', ppString('fullscreen', 'Fullscreen'));
        }
    }

    /**
     * Expose the slider position as readable text, e.g. "03:12 of 45:00".
     *
     * Writes only when the text changes, so it is cheap on every timeupdate.
     */
    updateValueText() {
        const slider = this.seekSlider;
        if (!slider) return;

        const current = this.formatTime(Number(slider.value));
        const duration = this.media ? this.media.duration : NaN;
        let text = current;
        if (duration && isFinite(duration)) {
            text = ppString('timeOf', '%1$s of %2$s')
                .replace('%1$s', current)
                .replace('%2$s', this.formatTime(duration));
        }

        if (text !== this.valueText) {
            this.valueText = text;
            slider.setAttribute('aria-valuetext', text);
        }
    }

    /**
     * Set the source URL for the audio element.
     *
     * Players without video use this, as before 8.5.0. HLS (8.5.0): built in
     * only on Apple's engine; elsewhere hls.js loads and attaches on Play,
     * so nothing is requested before Play.
     *
     * @param {string} url - The URL of the audio file.
     */
    setSrc(url, options = {}) {
        if (this.plan.length) this.unload();
        this.destroyHls();
        this.pendingHls = '';
        this.clearSourceElements();
        this.sourceUrl = url;
        this.sourceReady = Promise.resolve();

        const mimeType = options.mimeType || '';
        if ((options.isHls || this.isHlsSource(url, mimeType)) && !this.canPlayHlsNatively(mimeType)) {
            this.pendingHls = url;
            this.resetEmpty();
        } else {
            this.media.src = url;
        }

        this.resetControls();
        this.updateVideoLayers();
    }

    /**
     * Get media src.
     */
    getSrc() {
        if (this.plan.length) return this.plan[this.step] ? this.plan[this.step].url : '';
        return this.sourceUrl || this.media.src;
    }

    /**
     * Load the audio. A waiting HLS stream loads on Play instead.
     */
    load() {
        if (this.hls || this.pendingHls) return this.sourceReady;

        return this.sourceReady.then(() => {
            if (!this.hls && !this.pendingHls) this.media.load();
        });
    }

    /**
     * Play current media after pending source setup.
     */
    play() {
        this.wantsPlay = true;
        const element = this.media;
        const attempt = this.plan.length ? this.planKey + '#' + this.step : '';
        const played = this.sourceReady
            .then(() => (this.pendingHls ? this.attachPendingHls() : null))
            .then(() => this.media.play());
        if (!attempt) return played;

        // Video podcasting: when this attempt failed and the next one took
        // over, or Play was interrupted, the rejection is expected.
        return played.catch((error) => {
            const movedOn = element !== this.media || attempt !== this.planKey + '#' + this.step;
            if (movedOn || (error && 'AbortError' === error.name)) return;
            throw error;
        });
    }

    /**
     * Attach the waiting HLS stream with hls.js (loaded now, on Play).
     *
     * If hls.js can't load or isn't supported, the next attempt plays (the
     * MP4, then the audio); a player without video gives the URL to the
     * element, as before.
     */
    attachPendingHls() {
        const url = this.pendingHls;
        const element = this.media;
        this.pendingHls = '';
        if (!url) return Promise.resolve();

        const useElement = () => {
            if (element !== this.media) return;
            if (this.plan.length && this.tryNext()) return;
            element.src = url;
        };

        return this.loadHlsLibrary().then(() => {
            if (element !== this.media) return;
            if (!window.Hls || !window.Hls.isSupported()) {
                useElement();
                return;
            }
            this.destroyHls();
            this.hls = new window.Hls({
                capLevelToPlayerSize: 'VIDEO' === element.tagName,
                enableWorker: true
            });
            this.attachHlsErrorHandler();
            this.hls.loadSource(url);
            this.hls.attachMedia(element);
        }).catch(useElement);
    }

    /**
     * Attach an HLS source using hls.js.
     *
     * @deprecated 8.5.0 hls.js attaches on Play (attachPendingHls).
     */
    attachHlsSource(url) {
        this.pendingHls = url;
        return this.attachPendingHls();
    }

    /**
     * The kind of element playing now ('audio' or 'video').
     *
     * @since 8.5.0
     */
    get kind() {
        const step = this.plan[this.step];
        return step ? step.kind : (this.media && 'VIDEO' === this.media.tagName ? 'video' : 'audio');
    }

    /**
     * Prepare an episode's media (video podcasting) for `kind`, by default
     * the episode's primary kind. Nothing is requested before Play.
     *
     * Ported from: universal-pp/packages/player/src/media-engine.js#load
     *
     * @since 8.5.0
     *
     * @param {Object} media   `{ audio, video, primary }` (media-sources.js episodeMedia()).
     * @param {Object} options `{ kind, poster }`.
     * @return {boolean} False when the same files are already loaded.
     */
    loadEpisode(media, options = {}) {
        const kind = options.kind || (media ? media.primary : 'audio');
        const plan = playbackPlan(media, kind, { nativeHls: this.canPlayHlsNatively() });
        this.poster = options.poster || '';
        const key = this.keyOf(plan);
        if (key && key === this.planKey) return false;
        this.unload();
        this.destroyHls();
        this.clearSourceElements();
        this.sourceUrl = '';
        this.sourceReady = Promise.resolve();
        this.plan = plan;
        this.planKey = key;
        this.step = 0;
        this.resetControls();
        if (plan.length) this.useStep();
        this.resetEmpty();
        if (this.video) this.setVideoPoster();
        this.notify('episode');
        return true;
    }

    /**
     * Switch between listening and watching, keeping the position and
     * whether it was playing.
     *
     * Ported from: universal-pp/packages/player/src/media-engine.js#switchKind
     *
     * @since 8.5.0
     *
     * @return {boolean} False when the episode has nothing to switch to.
     */
    switchKind(media, kind) {
        if (kind === this.kind) return false;
        const plan = playbackPlan(media, kind, { nativeHls: this.canPlayHlsNatively() });
        if (!plan.length || plan[0].kind !== kind) return false;
        const time = this.media.currentTime || 0;
        const playing = !this.media.paused;
        const leaving = this.state();
        this.media.pause();
        if (this.parked && this.parked.kind === kind) {
            this.restore(this.parked);
        } else {
            this.release(this.parked);
            this.hls = null;
            this.pendingHls = '';
            this.plan = plan;
            this.planKey = this.keyOf(plan);
            this.step = 0;
            this.useStep();
        }
        this.parked = leaving;
        this.seekTo(time);
        if (playing) this.play().catch(() => {});
        return true;
    }

    /** Everything needed to come back to the element playing now. */
    state() {
        return { kind: this.kind, media: this.media, hls: this.hls, pendingHls: this.pendingHls, plan: this.plan, planKey: this.planKey, step: this.step };
    }

    restore(state) {
        this.useElement(state.media);
        this.hls = state.hls;
        this.pendingHls = state.pendingHls;
        this.plan = state.plan;
        this.planKey = state.planKey;
        this.step = state.step;
        this.parked = null;
        this.displayDuration();
        this.setSliderMax();
    }

    /** Free a parked element (another episode, or a fallback that needs its element). */
    release(state) {
        if (!state) return;
        state.media.pause();
        if (state.hls && 'function' === typeof state.hls.destroy) state.hls.destroy();
        state.media.removeAttribute('src');
        if (this.parked === state) this.parked = null;
    }

    /** At once when the element knows its length, else when it does. */
    seekTo(time) {
        this.resumeAt = null;
        if (!(time > 0)) return;
        if (this.media.readyState > 0 && isFinite(this.media.duration)) this.media.currentTime = Math.min(time, this.media.duration);
        else this.resumeAt = time;
    }

    keyOf(plan) {
        return plan.map((step) => step.mode + ' ' + step.url).join('\n');
    }

    /** Make the current attempt's element current and give it its source. */
    useStep() {
        const step = this.plan[this.step];
        const element = 'video' === step.kind ? this.ensureVideo() : this.audio;
        if (!element) return;
        this.useElement(element);
        if ('hlsjs' === step.mode) {
            element.removeAttribute('src');
            this.pendingHls = step.url;
        } else {
            // Setting src starts loading by itself; an explicit load() would
            // make Chrome ignore preload="none" and fetch before Play.
            element.src = step.url;
        }
    }

    /**
     * Make an element current: listeners added with on() move to it, and it
     * keeps the speed, volume and mute of the one before.
     */
    useElement(element) {
        const previous = this.element;
        if (previous && previous !== element) {
            element.playbackRate = previous.playbackRate;
            element.defaultPlaybackRate = previous.defaultPlaybackRate;
            element.volume = previous.volume;
            element.muted = previous.muted;
        }
        this.media = element;
        if (this.container) this.container.classList.toggle('ppjs__watching', 'VIDEO' === element.tagName && element === this.video);
        if (previous !== element && (!previous || previous.tagName !== element.tagName)) this.notify('kind', 'VIDEO' === element.tagName ? 'video' : 'audio');
    }

    /** The <video> element, created on first use next to the <audio>. */
    ensureVideo() {
        if (!this.video && this.audio) {
            const video = document.createElement('video');
            video.id = `${this.id}-video`;
            video.className = 'pp-podcast-episode pp-video-element';
            video.preload = 'none';
            video.playsInline = true;
            video.setAttribute('playsinline', '');
            video.controls = false;
            this.audio.insertAdjacentElement('afterend', video);
            this.video = video;
            this.setVideoPoster();
            this.watchElement(video);
            this.notify('video', video);
        }
        return this.video;
    }

    setVideoPoster() {
        if (!this.video) return;
        if (this.poster) this.video.setAttribute('poster', this.poster);
        else this.video.removeAttribute('poster');
    }

    /**
     * The current attempt failed: try the next one (HLS, then the MP4,
     * then the audio), keeping the position. Dispatches `fallback` on the
     * new element when the kind changes.
     *
     * Ported from: universal-pp/packages/player/src/media-engine.js#tryNext
     */
    tryNext() {
        if (this.step + 1 >= this.plan.length) return false;
        const time = this.media.currentTime || 0;
        const from = this.kind;
        const resume = this.wantsPlay; // detaching pauses, which clears it
        this.detach(this.media);
        this.step++;
        const next = this.plan[this.step];
        const parked = this.parked;
        if (parked && parked.kind === next.kind && parked.media === ('video' === next.kind ? this.video : this.audio)) {
            const { plan, step, planKey } = this;
            if (parked.plan[parked.step] && parked.plan[parked.step].url === next.url) {
                this.restore(parked);
                this.plan = plan;
                this.step = step;
                this.planKey = planKey;
            } else {
                this.release(parked);
                this.useStep();
            }
        } else {
            this.useStep();
        }
        this.seekTo(time);
        if (from !== this.kind) {
            this.media.dispatchEvent(new CustomEvent('fallback', { detail: { from, to: this.kind } }));
        }
        if (resume) this.play().catch(() => {});
        return true;
    }

    /** Stop an element and free hls.js, without touching the plan. */
    detach(element) {
        element.pause();
        this.destroyHls();
        this.pendingHls = '';
        element.removeAttribute('src');
    }

    /** Forget the episode's plan: back to the <audio>, nothing loaded. */
    unload() {
        this.release(this.parked);
        if (this.plan.length) this.detach(this.media);
        if (this.video && this.media !== this.video) this.video.removeAttribute('src');
        this.plan = [];
        this.planKey = '';
        this.step = 0;
        this.resumeAt = null;
        if (this.audio) this.useElement(this.audio);
    }

    /**
     * Load hls.js only when a non-native HLS source needs it.
     */
    loadHlsLibrary() {
        if (window.Hls) return Promise.resolve();
        if (MediaElem.hlsLoading) return MediaElem.hlsLoading;

        const settings = window.ppmejsSettings || {};
        const scriptUrl = settings.hlsSrc || '';

        if (!scriptUrl) return Promise.reject(new Error('HLS script URL is not available.'));

        MediaElem.hlsLoading = new Promise((resolve, reject) => {
            const existing = document.querySelector('script[data-podcast-player-hls]');
            if (existing) {
                existing.addEventListener('load', () => resolve());
                existing.addEventListener('error', reject);
                return;
            }

            const script = document.createElement('script');
            script.src = scriptUrl;
            script.async = true;
            script.dataset.podcastPlayerHls = '1';
            script.onload = () => resolve();
            script.onerror = reject;
            document.head.appendChild(script);
        });

        return MediaElem.hlsLoading;
    }

    /**
     * Get initial source child URL.
     */
    getSourceElementUrl() {
        const source = this.media.querySelector('source');
        return source ? source.getAttribute('src') : this.media.getAttribute('src');
    }

    /**
     * Get initial source child MIME type.
     */
    getSourceElementType() {
        const source = this.media.querySelector('source');
        return source ? source.getAttribute('type') : '';
    }

    /**
     * Remove source children after assigning active source.
     */
    clearSourceElements() {
        this.media.querySelectorAll('source').forEach((source) => source.remove());
        this.media.removeAttribute('src');
        // No load() here: when a new src follows, Firefox and Safari take this
        // load() as a request to fetch it, ignoring preload="none". Setting src
        // restarts loading by itself; callers that leave the element empty call
        // resetEmpty().
    }

    /**
     * Reset an element that was left without a source (stops the old episode).
     * Nothing to fetch, so this is safe before Play.
     */
    resetEmpty() {
        if (!this.media.src) this.media.load();
    }

    /**
     * Check whether a source is HLS.
     */
    isHlsSource(url, mimeType = '') {
        const type = String(mimeType || '').toLowerCase();
        const hlsTypes = [
            'application/x-mpegurl',
            'application/vnd.apple.mpegurl',
            'audio/x-mpegurl',
            'audio/mpegurl',
            'video/x-mpegurl',
            'video/mpegurl'
        ];

        if (hlsTypes.includes(type)) return true;

        const path = String(url || '').split('?')[0].toLowerCase();
        return path.endsWith('.m3u8');
    }

    /**
     * Check native browser HLS support.
     */
    canPlayHlsNatively() {
        // 8.5.0: only Apple's engine. Chrome answers "maybe" but fails on
        // Android (error 4), so canPlayType alone isn't trusted.
        return nativeHlsSupported(window.navigator, this.media);
    }

    /**
     * Add hls.js error recovery.
     */
    attachHlsErrorHandler() {
        if (!this.hls || !window.Hls || !window.Hls.Events) return;

        const hls = this.hls;
        hls.on(window.Hls.Events.ERROR, (event, data) => {
            if (!data || !data.fatal || hls !== this.hls) return;

            if (this.plan.length) {
                // Video podcasting: the next attempt (the MP4, then the audio).
                if (!this.tryNext()) {
                    this.destroyHls();
                    this.media.dispatchEvent(new Event('error'));
                }
            } else if (data.type === window.Hls.ErrorTypes.MEDIA_ERROR) {
                hls.recoverMediaError();
            } else {
                this.destroyHls();
            }
        });
    }

    /**
     * Destroy active hls.js instance.
     */
    destroyHls() {
        if (this.hls && 'function' === typeof this.hls.destroy) {
            this.hls.destroy();
        }
        this.hls = null;
    }

    /**
     * Set video poster image.
     *
     * @param {string} url Poster URL.
     */
    setPoster(url) {
        if (!this.isVideo) return;

        const poster = url || '';
        const posterContainer = this.layers ? this.layers.querySelector('.ppjs__poster') : false;

        if (poster) {
            this.media.setAttribute('poster', poster);
            if (posterContainer) {
                posterContainer.innerHTML = '';
                const image = document.createElement('img');
                image.src = poster;
                image.alt = '';
                posterContainer.appendChild(image);
            }
        } else {
            this.media.removeAttribute('poster');
            if (posterContainer) posterContainer.innerHTML = '';
        }

        this.updateVideoLayers();
    }

    formatTime(secs) {
        if (!secs || isNaN(secs)) return '00:00';
        const hours = Math.floor(secs / 3600);
        const minutes = Math.floor((secs % 3600) / 60);
        const seconds = Math.floor(secs % 60);

        return (hours ? `${hours}:` : '') + String(minutes).padStart(2, '0') + ':' + String(seconds).padStart(2, '0');
    };

    displayDuration() {
        const durationContainer = this.controls.querySelector('.ppjs__duration');
        if (durationContainer) {
            durationContainer.textContent = this.formatTime(this.media.duration);
        }
    };
    
    setSliderMax() {
        const secs = this.media.duration;
        if (isNaN(secs)) return;
        const seekSlider = this.controls.querySelector('.ppjs__seek-slider');
        seekSlider.max = Math.floor(secs);
        this.updateValueText();
    }

    resetControls() {
        if (!this.controls) return;

        const seekSlider = this.controls.querySelector('.ppjs__seek-slider');
        const currentTimeContainer = this.controls.querySelector('.ppjs__currenttime');
        const durationContainer = this.controls.querySelector('.ppjs__duration');

        if (seekSlider) {
            seekSlider.value = 0;
            seekSlider.style.setProperty('--pp-progress-value', '0%');
            seekSlider.style.setProperty('--buffered-width', '0%');
        }
        if (currentTimeContainer) {
            currentTimeContainer.textContent = '00:00';
        }
        if (durationContainer) {
            durationContainer.textContent = '00:00';
        }
        this.valueText = null;
        this.updateValueText();
    }

    setAspectRatio() {
        if (!this.container) return;

        const width = parseInt(this.media.getAttribute('width'), 10);
        const height = parseInt(this.media.getAttribute('height'), 10);
        if (width > 0 && height > 0) {
            this.container.style.aspectRatio = `${width} / ${height}`;
        }
    }

    toggleLoading(show) {
        if (!this.layers) return;

        const loading = this.layers.querySelector('.ppjs__overlay-loading-layer');
        if (loading) {
            loading.style.display = show ? '' : 'none';
        }
    }

    updateVideoLayers() {
        if (!this.isVideo || !this.layers) return;

        const showPoster = this.media.paused && (0 === this.media.currentTime || this.media.ended || 0 === this.media.readyState);
        const poster = this.layers.querySelector('.ppjs__poster');
        const playOverlay = this.layers.querySelector('.ppjs__overlay-play');
        const playButton = this.layers.querySelector('.ppjs__overlay-button');

        this.layers.style.display = '';

        if (poster) {
            poster.style.display = showPoster && poster.children.length ? '' : 'none';
        }
        if (playOverlay) {
            playOverlay.style.backgroundColor = this.media.paused ? 'rgba(0, 0, 0, 0.2)' : 'transparent';
        }
        if (playButton) {
            playButton.style.display = this.media.paused ? '' : 'none';
        }
    }

    toggleFullscreen() {
        if (!this.container) return;

        if (this.isFullscreen()) {
            this.exitFullscreen();
        } else {
            this.enterFullscreen();
        }
    }

    enterFullscreen() {
        const elem = this.container;
        const request = elem.requestFullscreen || elem.webkitRequestFullscreen || elem.mozRequestFullScreen || elem.msRequestFullscreen;

        if (request) {
            const result = request.call(elem);
            if (result && result.catch) result.catch(() => {});
        } else if (this.media.webkitEnterFullscreen) {
            this.media.webkitEnterFullscreen();
        }
    }

    exitFullscreen() {
        const exit = document.exitFullscreen || document.webkitExitFullscreen || document.mozCancelFullScreen || document.msExitFullscreen;
        if (exit) {
            const result = exit.call(document);
            if (result && result.catch) result.catch(() => {});
        }
    }

    isFullscreen() {
        const fullscreenElement = document.fullscreenElement || document.webkitFullscreenElement || document.mozFullScreenElement || document.msFullscreenElement;
        return fullscreenElement === this.container;
    }

    updateFullscreenState() {
        if (!this.container || !this.controls) return;

        const fullscreen = this.isFullscreen();
        const button = this.controls.querySelector('.ppjs__fullscreen-button');
        this.container.classList.toggle('ppjs__container-fullscreen', fullscreen);
        if (button) {
            button.classList.toggle('ppjs__unfullscreen', fullscreen);
            const control = button.querySelector('button');
            if (control) {
                control.setAttribute(
                    'aria-label',
                    fullscreen ? ppString('exitFullscreen', 'Exit fullscreen') : ppString('fullscreen', 'Fullscreen')
                );
            }
        }
    }

    destroy() {
        if (this.media) this.media.pause();
        this.unload();
        this.destroyHls();
        if (this.video) {
            this.video.removeAttribute('src');
            this.video.remove();
            this.video = null;
        }
        if (this.fullscreenListener) {
            document.removeEventListener('fullscreenchange', this.fullscreenListener);
            document.removeEventListener('webkitfullscreenchange', this.fullscreenListener);
        }
        if (MediaElem.currentlyPlayingInstance === this) MediaElem.currentlyPlayingInstance = null;
    }

    removeMeJs() {
        const mejs = this.media.closest('.mejs__container');
        if (mejs && mejs.id && window.mejs?.players?.[mejs.id]?.remove) {
            window.mejs.players[mejs.id].remove();
        }
    }
}
export default MediaElem;
