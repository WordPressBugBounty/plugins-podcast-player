import props from './variables';
import { syncExpanded, isKeyboardClick, focusIfPresent } from './a11y';

class PodcastHeader {

	/**
	 * Screen resize timeout.
	 */
	resizeTimeout = null;

	/**
	 * Manage podcast player header elements.
	 * 
	 * @since 1.3
	 * 
	 * @param {string} id Podcast player ID. 
	 */
	constructor(id) {

		// Define variables.
		this.id = id;
		this.podcast = props[id].podcast;
		this.instance = props[id].instance;

		// Display Main Subscription menu items.
		this.mainMenuItems();

		this.menuToggle = this.podcast.find('.pod-items__menu-open');
		this.infoToggle = this.podcast.find('.pod-launch__info');

		// Run methods.
		this.events();
		syncExpanded();
	}

	// Display main menu items.
	mainMenuItems() {
		const count = this.podcast.attr('data-main-items');
		const launcher = this.podcast.find('.pod-content__launcher');
		const wrap = this.podcast.find('.pod-items__navi-menu');
		if (! count) {
			// Place this menu in the launcher.
			if (launcher.length) {
				launcher.prepend(wrap.clone());
			}
			return;
		}

		const menu  = wrap.find('#podcast-menu-' + this.instance);
		if (! menu.length) return;
		const items  = menu.find('.menu-item > a').slice(0, count);
		const mitems = items.clone();
		items.closest('.menu-item').hide();
		jQuery.each(
			mitems, function(index, item) {
				const $item = jQuery(item);
				const elems = $item.find('.subscribe-item');
				$item.addClass(elems.attr('class')).addClass('pp-badge');
				$item.html(elems.html());
			}
		);
		wrap.prepend(mitems);

		if (menu.find('.menu-item').length <= count) {
			menu.closest('.pod-items__menu').hide();
		}

		// Place this menu in the launcher.
		if (launcher.length) {
			launcher.prepend(wrap.clone());
		}
	}

	// Event handling.
	events() {

		this.menuToggle.on('click', function() {
			this.menuToggle.closest('.pod-items__menu').toggleClass('toggled-window');
			this.menuToggle.toggleClass('toggled-on');
			syncExpanded();
		}.bind(this) );

		this.infoToggle.on('click', function(e) {
			this.podcast.toggleClass('header-toggle');
			this.infoToggle.toggleClass('toggled-on');
			syncExpanded();

			// The information opens above the launcher: keyboard focus moves into it.
			if (isKeyboardClick(e) && this.infoToggle.hasClass('toggled-on')) {
				const info = this.podcast.find('.pod-info').first();
				if (! info.attr('tabindex')) info.attr('tabindex', '-1');
				focusIfPresent(info);
			}
		}.bind(this) );

		// Escape inside the open information closes it and returns focus to the launcher.
		this.podcast.on('keyup', '.pod-info', function(e) {
			if ('Escape' !== e.key || ! this.infoToggle.hasClass('toggled-on')) return;
			// An open popup inside the information (subscribe menu) closes first, on its own.
			if (jQuery(e.target).closest('.toggled-window').length) return;
			this.podcast.removeClass('header-toggle');
			this.infoToggle.removeClass('toggled-on');
			syncExpanded();
			focusIfPresent(this.infoToggle.first());
		}.bind(this) );
	}
}

export default PodcastHeader;
