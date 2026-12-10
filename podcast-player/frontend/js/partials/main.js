import props from './variables';
import Podcast from './podcast';
import Modal from './modal';
import MediaElem from './mediaelem';
import { spaceActivatesButtonLinks } from './a11y';

( $ => {

	'use strict';

	const podcasts = $( '.pp-podcast' );
	const spodcast = $( '.pp-social-shared' ).first();
	const settings = window.ppmejsSettings || {};
	const modal = settings.isPremium ? new Modal() : '';
	spaceActivatesButtonLinks();

	podcasts.each( function() {
		const podcast = $(this);
		createPodcast(podcast);
	} );

	// Elementor replaces widget markup when settings change, without reloading the page.
	let elementorRegistered = false;
	function registerElementorPlayer() {
		if (elementorRegistered || !window.elementorFrontend || !window.elementorFrontend.hooks) return;
		elementorRegistered = true;
		const Base = window.elementorModules && window.elementorModules.frontend.handlers.Base;
		if (!Base) return;
		class ElementorPlayer extends Base {
			onInit() {
				super.onInit();
				this.players = [];
				this.$element.find('.pp-podcast').each((index, node) => {
					createPodcast($(node));
					this.players.push({ id: node.id, node });
				});
			}
			onDestroy() {
				(this.players || []).forEach(({ id, node }) => queueMicrotask(() => {
					// Repeated ready events can replace the handler while keeping the same DOM.
					if (node.isConnected) return;
					const data = props[id];
					if (!data || data.podcast[0] !== node) return;
					if (data.controller) data.controller.destroy();
					if (data.modal && data.modal.mediaObj === data.mediaObj) data.modal.modalClose();
					[data.mediaObj, data.msgMediaObj].filter(Boolean).forEach(media => media.destroy());
					// Playback can move this element into the shared modal outside the widget.
					data.singleWrap.remove();
					delete props[id];
					delete props.podcastPlayerData[id];
				}));
				super.onDestroy();
			}
		}
		window.elementorFrontend.hooks.addAction('frontend/element_ready/podcast-player.default', scope => {
			window.elementorFrontend.elementsHandler.addHandler(ElementorPlayer, { $element: scope });
		});
	}
	$(window).on('elementor/frontend/init', registerElementorPlayer);
	registerElementorPlayer();

	document.addEventListener('animationstart', playerAdded, false); // Standard + firefox
	document.addEventListener('MSAnimationStart', playerAdded, false); // IE
	document.addEventListener('webkitAnimationStart', playerAdded, false); // Chrome + Safari

	function playerAdded(e) {
		const podcast = $(e.target);
		if (!podcast.hasClass('pp-podcast') || podcast.hasClass('pp-podcast-added')) {
			return;
		}
		createPodcast(podcast);
	}

	function createPodcast(podcast) {
		if (podcast.hasClass('pp-podcast-added')) return;

		const id = podcast.attr('id');
		const hasParentPodcast = podcast.parents('.pp-podcast').length;
		if (hasParentPodcast) return;

		podcast.find('.pp-podcast').remove();

		const idPlayer = id + '-player';
		const mediaObj = new MediaElem(idPlayer);
		if (!mediaObj) return;

		const list = podcast.find('.pod-content__list');
		const episode = podcast.find('.pod-content__episode');
		const episodes = list.find('.episode-list__wrapper');
		const single = episode.find('.episode-single__wrapper');
		const singleWrap = podcast.find('.pp-podcast__single').first();
		const player = podcast.find('.pp-podcast__player');
		const amsg = podcast.find('.pp-player__amsg');
		const fetched = false;
		const msgMediaObj = amsg.length ? new MediaElem(id + '-amsg-player') : false;

		if ('undefined' === typeof props.podcastPlayerData[id]) {
			const pdata = podcast.data("ppsdata");
			if (pdata) props.podcastPlayerData[id] = pdata;
			else return;
		}

		const instance = id.replace('pp-podcast-', '');
		props[id] = {podcast, mediaObj, settings, list, episode, msgMediaObj, amsg, episodes, single, player, modal, singleWrap, fetched, instance};
		podcast.addClass('pp-podcast-added');
		props[id].controller = new Podcast(id);
	}

	if ( spodcast.length ) $( 'html, body' ).animate({ scrollTop: spodcast.offset().top - 200 }, 400 );
	if ( settings.isPremium && settings.isSticky ) $(window).on('scroll', props.stickyonScroll.bind(props));

	// Adding global functions to control the podcast player globally.
	window.podcastPlayerPlay = () => {
		if ( MediaElem && MediaElem.currentlyPlayingInstance ) {
			// play() also attaches a waiting HLS stream (8.5.0).
			MediaElem.currentlyPlayingInstance.play();
		}
	}

	window.podcastPlayerPause = () => {
		if ( MediaElem && MediaElem.currentlyPlayingInstance ) {
			MediaElem.currentlyPlayingInstance.media.pause();
		}
	}
})(jQuery);
