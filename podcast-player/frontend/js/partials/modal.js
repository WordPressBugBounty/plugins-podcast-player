import { ppString, focusIfPresent, focusInsideOrLost, syncExpanded, focusableIn } from './a11y';

class Modal {

	/**
	 * Currently clicked list item.
	 */
	modal;

	/**
	 * Create and manager podcast player modal window.
	 * 
	 * @since 2.0 
	 */
	constructor() {

		this.settings = window.ppmejsSettings || {};
		this.mediaObj = false;
		this.msgMediaObj = false;

		// Scrolling specific
		this.bodyScrollDisabled = false;
		this.scrollPosition = 0;
		this.scrollingElem = document.scrollingElement || document.documentElement || document.body;

		// Create modal markup.
		this.setup();
		this.setupAuxTabs();

		// Run methods.
		this.events();

		// Element that opened the modal view from the keyboard (set by play.js).
		this.returnFocusTo = null;
		this.watchState();

		this.pauseMedia = this.mediaPause.bind(this);
		this.playMedia = this.mediaPlay.bind(this);
	}

	// Setup modal markup.
	setup() {
		const { ppClose, ppArrowUp, ppCloseBtnText, ppAuxModal, ppThumbsUp, ppThumbsDown } = this.settings;
		const close = jQuery('<button />', { class: 'pp-modal-close' }).html( ppCloseBtnText + ppArrowUp + ppClose );
		// These buttons contain only decorative (aria-hidden) icons, so name them.
		// jQuery's attribute setter escapes the translated values.
		const captionClose = jQuery('<button />', { class: 'pp-caption-close', 'aria-label': ppString('closeCaptions', 'Close captions') }).html( ppClose );
		const thumbUp = jQuery('<button />', { class: 'pp-thumbs-up', 'aria-label': ppString('likeEpisode', 'I like this episode') }).html( ppThumbsUp );
		const thumbDown = jQuery('<button />', { class: 'pp-thumbs-down', 'aria-label': ppString('dislikeEpisode', 'I do not like this episode') }).html( ppThumbsDown );
		const fbackClose = jQuery('<button />', { class: 'pp-fback-close', 'aria-label': ppString('closeFeedback', 'Close feedback') }).html( ppClose );
		const modal = `
		<div id="pp-modal-window" class="pp-modal-window">
			<div id="pp-closed-captions" class="pp-closed-captions">
				<div class="pp-caption-text"></div>
				${captionClose[0].outerHTML}
			</div>
			<div id="pp-user-feedback" class="pp-user-feedback">
				<div class="pp-user-feedback-initial">
					<div class="pp-user-feedback-message"></div>
					<div class="pp-user-feedback-buttons">${thumbUp[0].outerHTML}${thumbDown[0].outerHTML}</div>
				</div>
				<div class="pp-user-feedback-response"></div>
				${fbackClose[0].outerHTML}
			</div>
			<div class="pp-modal-container"><div class="pp-modal-wrapper"></div>${close[0].outerHTML}</div>
			${ppAuxModal}
		</div>`;
		jQuery('body').append(modal);
		this.modal = jQuery('#pp-modal-window');
	}

	// Event handling.
	events() {
		const _this   = this;
		const wrap    = _this.modal.find('.pp-modal-wrapper');
		const auxWrap = _this.modal.find('.pp-modal-aux-wrapper');
		const auxList = auxWrap.find('.pp-modal-tabs-list');
		const auxContent = auxWrap.find('.pp-modal-tabs-content');
		this.modal.on('click', '.pp-modal-close', function() {
			const $this = jQuery(this);

			if (_this.modal.hasClass('modal-view')) {
				if (_this.mediaObj.isVideo) {
					_this.modalClose();
				} else {
					_this.modal.removeClass('modal-view').addClass('inline-view');
					_this.scrollEnable();
				}
				return;
			}
			if (!$this.hasClass('modal-closed')) {
				$this.addClass('modal-closed');
				wrap.animate({height: 'toggle'}, 400);
			} else {
				$this.removeClass('modal-closed');
				wrap.animate({height: 'toggle'}, 400);
			}
			if (auxWrap.hasClass('aux-open')) {
				_this.modal.find('.ppjs__secondary-controls').find('.toggled').removeClass('toggled');
				auxWrap.find('.selected').removeClass('selected');
				auxList.hide();
				auxContent.empty();
				auxWrap.hide().removeClass('aux-open');
				syncExpanded();
			}
		});

		this.modal.on('click', '.pp-text-aux-btn', function() {
			const $this = jQuery(this);
			if ($this.hasClass('toggled')) {
				$this.removeClass('toggled');
				auxList.hide();
				auxWrap.find('.selected').removeClass('selected');
				auxContent.empty();
				auxWrap.animate({height: 'toggle'}, 200).removeClass('aux-open');
			} else {
				const html = wrap.find('.episode-single__wrapper').html();
				$this.addClass('toggled');
				auxList.hide();
				auxWrap.find('.selected').removeClass('selected');
				auxWrap.find('.content-tab').addClass('selected');
				auxContent.empty().html(html).show();
				auxWrap.addClass('aux-open').animate({height: 'toggle'}, 200);
				// WCAG 2.4.3: focus moves into what opened; Escape brings it back (below).
				focusIfPresent(auxWrap.find('.pp-modal-tabs-item.selected'));
			}
			syncExpanded();
		});

		this.modal.on('click', '.pp-modal-tabs-item', function() {
			const $this = jQuery(this);
			if (!$this.hasClass('selected')) {
				$this.parent().find('.selected').removeClass('selected');
				$this.addClass('selected');
				if ($this.hasClass('lists-tab')) {
					const actEpisode = auxList.find('.activeEpisode');
					auxContent.hide();
					auxList.fadeIn();
					if (actEpisode.length) {
						auxWrap.animate({ scrollTop: auxWrap.scrollTop() + actEpisode.position().top }, 400 );
					}
				} else if ($this.hasClass('content-tab')) {
					auxList.hide();
					auxContent.fadeIn();
				}
			}
		});

		jQuery(document).on('keyup', function(event) {
			if ('Escape' === event.key) {
				// The episode text window closes first, on its own.
				if (auxWrap.hasClass('aux-open')) {
					_this.closeAux();
					return;
				}
				if ( !_this.modal.hasClass('media-paused') ) {
					if (_this.modal.hasClass('modal-view') && !_this.mediaObj.isVideo) {
						_this.modal.removeClass('modal-view').addClass('inline-view');
						_this.scrollEnable();
					}
				} else {
					_this.modalClose();
				}
			}
		});

		// WCAG 2.4.3: while the modal view covers the page, Tab and Shift+Tab stay inside it.
		jQuery(document).on('keydown', function(event) {
			if ('Tab' !== event.key || !_this.modal.hasClass('pp-modal-open') || !_this.modal.hasClass('modal-view')) return;
			const items = focusableIn(_this.modal);
			if (!items.length) return;
			const first = items[0];
			const last = items[items.length - 1];
			const active = document.activeElement;
			if (!_this.modal[0].contains(active)) {
				event.preventDefault();
				first.focus();
			} else if (event.shiftKey && active === first) {
				event.preventDefault();
				last.focus();
			} else if (!event.shiftKey && active === last) {
				event.preventDefault();
				first.focus();
			}
		});

		// List and grid styles: for the keyboard, the sticky player sits right after the playing episode.
		jQuery(document).on('keydown', function(event) {
			if ('Tab' === event.key) _this.bridgeTab(event);
		});

		this.modal.on('click', function(e) {
			const elem = jQuery(e.target);
			if (!_this.modal.hasClass('modal-view')) return;
			if (elem.closest('.pp-modal-wrapper').length || elem.closest('.pp-modal-close').length) return;
			if (_this.modal.hasClass('media-paused')) {
				_this.modalClose();
			} else {
				if (_this.mediaObj.isVideo) {
					_this.modalClose();
				} else {
					_this.modal.removeClass('modal-view').addClass('inline-view');
					_this.scrollEnable();
				}
			}
		});
	}

	/**
	 * The episode text window's tabs (All Episodes, Shownotes) are list items in an
	 * overridable template (auxmodal.php). Make them a keyboard-operable tab list from here, so
	 * theme overrides get it too (WCAG 2.1.1, 4.1.2): Enter or Space selects, arrow keys,
	 * Home and End move between them. Their state follows the existing "selected" class.
	 */
	setupAuxTabs() {
		const auxWrap = this.modal.find('.pp-modal-aux-wrapper');
		const tablist = auxWrap.find('.pp-modal-tabs').first();
		const tabs = tablist.find('.pp-modal-tabs-item');
		if (!tabs.length) return;
		tablist.attr({ role: 'tablist', 'aria-label': ppString('episodeText', 'Episode text') });
		[['lists-tab', '.pp-modal-tabs-list'], ['content-tab', '.pp-modal-tabs-content']].forEach(([tabClass, panelSelector]) => {
			const tab = tabs.filter('.' + tabClass);
			const panel = auxWrap.find(panelSelector).first();
			if (!tab.length || !panel.length) return;
			const tabId = 'pp-aux-' + tabClass;
			tab.attr({ role: 'tab', id: tabId, 'aria-controls': tabId + '-panel' });
			panel.attr({ role: 'tabpanel', id: tabId + '-panel', 'aria-labelledby': tabId });
		});
		// Show notes may hold no links: focusable, so keyboard users can scroll them.
		auxWrap.find('.pp-modal-tabs-content').first().attr('tabindex', '0');

		const sync = () => tabs.each(function() {
			const selected = this.classList.contains('selected');
			if (this.getAttribute('aria-selected') !== String(selected)) this.setAttribute('aria-selected', String(selected));
			if (this.getAttribute('tabindex') !== (selected ? '0' : '-1')) this.setAttribute('tabindex', selected ? '0' : '-1');
		});
		sync();
		if ('undefined' !== typeof MutationObserver) {
			new MutationObserver(sync).observe(tablist[0], { subtree: true, attributes: true, attributeFilter: ['class'] });
		}

		tablist.on('keydown', '.pp-modal-tabs-item', function(event) {
			const list = tabs.toArray();
			const index = list.indexOf(this);
			const rtl = 'rtl' === getComputedStyle(this).direction;
			let next = null;
			if ('Enter' === event.key || ' ' === event.key) {
				event.preventDefault();
				jQuery(this).trigger('click');
				return;
			}
			if ('ArrowRight' === event.key) next = list[(index + (rtl ? -1 : 1) + list.length) % list.length];
			if ('ArrowLeft' === event.key) next = list[(index + (rtl ? 1 : -1) + list.length) % list.length];
			if ('Home' === event.key) next = list[0];
			if ('End' === event.key) next = list[list.length - 1];
			if (next) {
				event.preventDefault();
				next.focus();
				jQuery(next).trigger('click');
			}
		});
	}

	/**
	 * List and grid styles play in the sticky player, which sits at the end of the page. For the
	 * keyboard it sits right after the playing episode: Tab from that episode's last control goes
	 * into the sticky player, and Tab from its last control on to what follows the episode;
	 * Shift+Tab the other way. The window stays at the end of <body> (inside the post content,
	 * theme styles would reach it), so the keys are redirected rather than the window moved.
	 * Reached from the end of the page instead, Tab leaves it as usual, so nobody goes round in a loop.
	 *
	 * @param {jQuery.Event} event Tab keydown.
	 */
	bridgeTab(event) {
		const win = this.modal[0];
		if (!win) return; // Modal not mounted (see watchState).
		const inBar = win.contains(event.target);
		const entered = this.barEnteredFromList;
		this.barEnteredFromList = inBar && entered;
		if (!this.modal.hasClass('pp-modal-open') || !this.modal.hasClass('inline-view')) return;
		const podcast = jQuery('#pp-modal-placeholder').closest('.pp-podcast');
		if (!podcast.length || !podcast.hasClass('postview')) return;
		const entry = podcast.find('.episode-list .pod-entry.activeEpisode')[0];
		if (!entry) return;
		const barItems = focusableIn(this.modal);
		const pageItems = focusableIn(podcast);
		const entryItems = pageItems.filter((node) => entry.contains(node));
		if (!barItems.length || !entryItems.length) return;
		const lastOfEntry = entryItems[entryItems.length - 1];
		const after = pageItems[pageItems.indexOf(lastOfEntry) + 1] || null;
		let target = null;
		if (!inBar) {
			if (!event.shiftKey && event.target === lastOfEntry) target = barItems[0];
			else if (event.shiftKey && after && event.target === after) target = barItems[barItems.length - 1];
			this.barEnteredFromList = !!target;
		} else if (entered) {
			if (!event.shiftKey && event.target === barItems[barItems.length - 1]) target = after;
			else if (event.shiftKey && event.target === barItems[0]) target = lastOfEntry;
			if (target) this.barEnteredFromList = false;
		}
		if (!target) return;
		event.preventDefault();
		target.focus();
	}

	/**
	 * Close the episode text window, as its toggle button does. Focus goes back to that
	 * button when it was inside the window (or lost).
	 */
	closeAux() {
		const auxWrap = this.modal.find('.pp-modal-aux-wrapper');
		const btn = this.modal.find('.pp-text-aux-btn.toggled').first();
		if (!btn.length) return;
		const focusWasInside = focusInsideOrLost(auxWrap);
		btn.trigger('click');
		if (focusWasInside) focusIfPresent(btn);
	}

	/**
	 * Accessibility follow-ups of the modal's state, whichever code changes it
	 * (its classes are toggled from several places):
	 * - WCAG 2.4.3: when the modal view closes (Escape, close button, backdrop)
	 *   with focus inside it or lost, focus returns to what opened it.
	 * - WCAG 2.4.11: while the sticky inline player covers the bottom of the
	 *   window, the page scrolls focused content into view above it.
	 */
	watchState() {
		// Not mounted when created before <body> exists (block editor iframe runs scripts in <head>).
		if ('undefined' === typeof MutationObserver || !this.modal.length) return;
		this.wasModalView = false;
		new MutationObserver(this.stateChanged.bind(this)).observe(this.modal[0], { attributes: true, attributeFilter: ['class'] });
		const container = this.modal.find('.pp-modal-container')[0];
		if (container && 'undefined' !== typeof ResizeObserver) {
			new ResizeObserver(this.reserveScrollSpace.bind(this)).observe(container);
		}
	}

	stateChanged() {
		const isModalView = this.modal.hasClass('pp-modal-open') && this.modal.hasClass('modal-view');
		if (this.wasModalView && ! isModalView && this.returnFocusTo) {
			const target = this.returnFocusTo;
			this.returnFocusTo = null;
			if (focusInsideOrLost(this.modal)) focusIfPresent(target);
		}
		this.wasModalView = isModalView;
		// The modal view is a dialog over the page; the sticky inline player is not.
		const win = this.modal[0];
		if (isModalView) {
			win.setAttribute('role', 'dialog');
			win.setAttribute('aria-modal', 'true');
			win.setAttribute('aria-label', ppString('episodePlayer', 'Episode player'));
		} else if (this.modal.hasClass('pp-modal-open') && this.modal.hasClass('inline-view')) {
			// The sticky player: a region screen-reader users can jump to, named after what it plays.
			const title = this.modal.find('.ppjs__podcast-title').first().text().trim();
			win.setAttribute('role', 'region');
			win.removeAttribute('aria-modal');
			win.setAttribute('aria-label', title ? ppString('nowPlaying', 'Now playing: %s').replace('%s', title) : ppString('stickyPlayer', 'Podcast player'));
		} else if (win.getAttribute('role')) {
			win.removeAttribute('role');
			win.removeAttribute('aria-modal');
			win.removeAttribute('aria-label');
		}
		this.reserveScrollSpace();
	}

	reserveScrollSpace() {
		const root = document.documentElement;
		const reserve = this.modal.hasClass('pp-modal-open') && this.modal.hasClass('inline-view');
		const height = reserve ? Math.ceil(this.modal.find('.pp-modal-container').outerHeight() || 0) : 0;
		if (height > 0) {
			if ('undefined' === typeof this.savedScrollPadding) this.savedScrollPadding = root.style.scrollPaddingBottom;
			root.style.scrollPaddingBottom = height + 'px';
		} else if ('undefined' !== typeof this.savedScrollPadding) {
			root.style.scrollPaddingBottom = this.savedScrollPadding;
			this.savedScrollPadding = undefined;
		}
	}

	// Create & display modal markup.
	create(elem, mediaObj, msgMediaObj, isModalView, mediaPause) {
		const placeHolder = jQuery('<div />', { id: 'pp-modal-placeholder' });
		const wrapper = this.modal.find('.pp-modal-wrapper');
		const podcast = elem.closest('.pp-podcast');
		const id = podcast.attr('id');
		const inst = id.replace( 'pp-podcast-', '' );
		const auxWrap = this.modal.find('.pp-modal-aux-wrapper');
		const auxList = auxWrap.find('.pp-modal-tabs-list');
		const _this = this;
		const clsTrasnfer = [
			'light-accent',
			'light-color',
			'hide-share',
			'hide-download',
			'hide-social',
			'single-episode',
			'single-audio',
			'modern'
		];
		let list;
		mediaPause = 'undefined' === typeof mediaPause ? true : mediaPause; 

		// Do not show aux list if single audio player OR discription hideen. 
		if (!podcast.is('.single-audio, .hide-content')) {
			list = podcast.find('.pod-content__list').clone();
			list.find('.pod-entry').each(function() {
				const _this = jQuery(this);
				_this.show().attr('data-pid', _this.attr('id')).
				removeAttr('id').
				removeClass('media-playing activeEpisode');
			});
	
			// If on a search request.
			list.find('.episode-list__load-more').show();
			list.find('.episode-list__search-results').hide();
	
			auxList.empty().append(list).addClass('lv3 postview');
	
			// Hide the search field unless we implement this feature.
			auxList.find('.episode-list__filters').hide();
		}

		if (podcast.hasClass('modern')) {
			const pptime = podcast.find('.ppjs__time');
			podcast.find('.ppjs__audio-timer').append(pptime);
		}

		// Add unique instance identifier class to aux Wrapper.
		auxWrap.addClass('aux-modal-' + inst);

		placeHolder.insertBefore(elem);
		if (! podcast.hasClass('postview')) {
			const loading = jQuery('<div />', { class: 'episode-search__loading'}).html(this.settings.ppVidLoading);
			placeHolder.height(elem.height()).html(loading);
		}
		wrapper.empty().append(elem);
		wrapper.children().wrapAll('<div class="modal-' + inst +'">');
		if (isModalView) {
			this.modal.addClass('modal-view pp-modal-open');
			this.scrollDisable();
		} else {
			this.modal.addClass('inline-view pp-modal-open');
		}

		// Transfer required styling classes from main player to sticky player.
		jQuery.each(
			clsTrasnfer,
			function( index, value ) {
				if (podcast.hasClass(value)) _this.modal.addClass(value);
			}
		);

		if (this.mediaObj && mediaPause) {
			this.mediaObj.media.pause();
		}
		this.mediaObj = mediaObj;
		this.msgMediaObj = msgMediaObj;
		this.mediaObj.media.addEventListener('ended', this.pauseMedia);
		this.mediaObj.media.addEventListener('pause', this.pauseMedia);
		this.mediaObj.media.addEventListener('play', this.playMedia);
		this.mediaObj.media.addEventListener('playing', this.playMedia);
		if (this.msgMediaObj) {
			this.msgMediaObj.media.addEventListener('ended', this.pauseMedia);
			this.msgMediaObj.media.addEventListener('pause', this.pauseMedia);
			this.msgMediaObj.media.addEventListener('play', this.playMedia);
			this.msgMediaObj.media.addEventListener('playing', this.playMedia);
		}
	}

	// Setup modal markup.
	mediaPause() {
		this.modal.addClass('media-paused');
		jQuery('#pp-modal-placeholder').parent().find('.activeEpisode').removeClass('media-playing');
	}

	// Setup modal markup.
	mediaPlay() {
		this.modal.removeClass('media-paused');
		jQuery('#pp-modal-placeholder').parent().find('.activeEpisode').addClass('media-playing');
	}

	// Close or minimize modal window.
	modalClose() {
		this.returnElem();
		this.modal.removeClass().addClass('pp-modal-window');
		this.scrollEnable();
		if (this.mediaObj) {
			this.mediaObj.media.pause();
			this.mediaObj = false;
		}
		if (this.msgMediaObj) {
			this.msgMediaObj.media.pause();
			this.msgMediaObj.media.currentTime = 0;
			this.msgMediaObj = false;
		}
	} 

	// Return element to its original position.
	returnElem() {
		const wrapper = this.modal.find('.pp-modal-wrapper');
		const auxWrapper = this.modal.find('.pp-modal-aux-wrapper');
		const elem = wrapper.find('.pp-podcast__single');
		const placeHolder = jQuery('#pp-modal-placeholder');
		const closeBtn = this.modal.find('.pp-modal-close');

		this.mediaObj.media.removeEventListener('ended', this.pauseMedia);
		this.mediaObj.media.removeEventListener('pause', this.pauseMedia);
		this.mediaObj.media.removeEventListener('play', this.pauseMedia);
		this.mediaObj.media.removeEventListener('playing', this.pauseMedia);
		if (this.msgMediaObj) {
			this.msgMediaObj.media.removeEventListener('ended', this.pauseMedia);
			this.msgMediaObj.media.removeEventListener('pause', this.pauseMedia);
			this.msgMediaObj.media.removeEventListener('play', this.playMedia);
			this.msgMediaObj.media.removeEventListener('playing', this.playMedia);
		}

		if (auxWrapper.length && auxWrapper.hasClass('aux-open')) {
			auxWrapper.removeClass('aux-open').hide();
			this.modal.find('.ppjs__secondary-controls').find('.toggled').removeClass('toggled');
		}
		syncExpanded();

		auxWrapper.removeClass().addClass('pp-modal-aux-wrapper');

		if (this.modal.hasClass('modern')) {
			const pptime = this.modal.find('.ppjs__time');
			this.modal.find('.ppjs__atime-container').append(pptime);
		}

		if (elem.length) {
			// Remove active class from the element.
			elem.removeClass('activePodcast');
			if (placeHolder.length) {
				//Returning elem to its original position.
				elem.insertAfter(placeHolder);
			}
		}

		if (placeHolder.length) {
			// remove activeEpisode.
			placeHolder.parent().find('.activeEpisode').removeClass('activeEpisode media-playing');
			placeHolder.remove();
		}

		// Reset close button classes.
		closeBtn.removeClass('modal-closed');

		// Reset modal class.
		this.modal.removeClass().addClass('pp-modal-window');

		// Removing temporary items.
		wrapper.empty().removeAttr('style');
	}

	/**
	 * Disable scroll on the element that scrolls the document.
	 * 
	 * @since 1.3.5
	 */
	scrollDisable() {

		// Return if scroll is already disabled.
		if (this.bodyScrollDisabled) {
			return;
		}

		this.scrollPosition = this.scrollingElem.scrollTop;
		this.bodyScrollDisabled = true;
		setTimeout(() => {
			this.scrollingElem.scrollTop = 0;
			this.scrollingElem.classList.add('no-scroll');
		}, 250);
	}

	/**
	 * Enable scroll on the element that scrolls the document.
	 * 
	 * @since 1.3.5
	 */
	scrollEnable() {

		// Return if scroll is already Enabled.
		if (! this.bodyScrollDisabled) {
			return;
		}

		this.scrollingElem.classList.remove('no-scroll');
		this.scrollingElem.scrollTop = this.scrollPosition;
		this.bodyScrollDisabled = false;
	}
}

export default Modal;
