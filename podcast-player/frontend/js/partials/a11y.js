/**
 * Small accessibility helpers shared by the frontend player scripts.
 *
 * @since 8.3.9
 */

/**
 * Get a translated UI string localized through ppmejsSettings.i18n.
 *
 * Settings may be filtered or missing (e.g. a third party replacing the i18n
 * array), so always fall back to the English string.
 *
 * Only ever insert the result with textContent/setAttribute, never as HTML.
 *
 * @param {string} key      i18n key.
 * @param {string} fallback English fallback.
 * @return {string}
 */
function ppString(key, fallback) {
	const settings = window.ppmejsSettings || {};
	const i18n = settings.i18n || {};
	return 'string' === typeof i18n[key] && i18n[key] ? i18n[key] : fallback;
}

/**
 * Give an element an accessible name unless it already has one.
 *
 * Respects names supplied by theme template overrides (text or aria-label).
 *
 * @param {Element} el   Target element.
 * @param {string}  name Accessible name.
 */
function ensureName(el, name) {
	if (!el || !name) return;
	if ((el.getAttribute('aria-label') || '').trim()) return;
	if ((el.getAttribute('aria-labelledby') || '').trim()) return;
	if ((el.textContent || '').trim()) return;
	el.setAttribute('aria-label', name);
}

/**
 * Blur a control only when it was activated with a pointer.
 *
 * Mouse users keep the existing behaviour (no lingering focus style after a
 * click), while keyboard users (click events with detail === 0) keep their
 * place in the tab order.
 *
 * @param {Event|jQuery.Event} event Click event (may be undefined).
 * @param {jQuery}             $btn  Control to blur.
 */
function blurIfPointer(event, $btn) {
	if (!event || !$btn) return;
	const detail = event.detail || (event.originalEvent && event.originalEvent.detail) || 0;
	if (detail > 0) {
		$btn.blur();
	}
}

/**
 * Toggles whose aria-expanded state is derived from existing CSS classes.
 *
 * The classes stay the single source of truth; this only mirrors them, so no
 * existing styling or third party code depending on them is affected.
 */
const EXPANDABLE = [
	{ selector: '.ppjs__share-button > button', isOpen: (btn) => btn.parentElement.classList.contains('toggled-window') },
	{ selector: '.ppjs__play-rate-button > button', isOpen: (btn) => btn.parentElement.classList.contains('toggled-window') },
	{
		selector: '.pod-items__menu-open',
		isOpen: (btn) => {
			const menu = btn.closest('.pod-items__menu');
			return menu ? menu.classList.contains('toggled-window') : btn.classList.contains('toggled-on');
		},
	},
	{ selector: '.pod-launch__info', isOpen: (btn) => btn.classList.contains('toggled-on') },
	{ selector: '.pp-text-aux-btn', isOpen: (btn) => btn.classList.contains('toggled') },
];

/**
 * Sync aria-expanded on every podcast player popup toggle in the document.
 *
 * Outside clicks and Escape close popups in all players at once, so the sync is
 * page wide rather than per player.
 */
function syncExpanded() {
	EXPANDABLE.forEach(({ selector, isOpen }) => {
		document.querySelectorAll(selector).forEach((btn) => {
			const value = isOpen(btn) ? 'true' : 'false';
			if (btn.getAttribute('aria-expanded') !== value) {
				btn.setAttribute('aria-expanded', value);
			}
		});
	});
}

/**
 * Whether a click came from the keyboard (Enter/Space on a control): such
 * clicks have no pointer, so their detail is 0.
 *
 * @param {Event|jQuery.Event} event Click event (may be undefined).
 * @return {boolean}
 */
function isKeyboardClick(event) {
	if (!event) return false;
	const detail = event.detail || (event.originalEvent && event.originalEvent.detail) || 0;
	return 0 === detail;
}

/**
 * The toggle button of the popup (speed, share or subscribe menu) that holds
 * an element, or null. Popups are marked open with the .toggled-window class.
 *
 * @param {Element} el Element inside a popup (usually document.activeElement).
 * @return {Element|null}
 */
function popupToggle(el) {
	const popup = el && el.closest ? el.closest('.toggled-window') : null;
	if (!popup) return null;
	return popup.querySelector('.pod-items__menu-open') || popup.querySelector(':scope > button');
}

/**
 * Move focus to an element if it is still in the page and visible.
 *
 * @param {Element|jQuery} target Element to focus.
 * @return {boolean} Whether focus moved.
 */
function focusIfPresent(target) {
	const el = target && target.jquery ? target[0] : target;
	if (!el || !document.contains(el) || !el.getClientRects().length) return false;
	el.focus();
	return document.activeElement === el;
}

/**
 * Whether keyboard focus is inside an element, or has been lost to the page body.
 *
 * @param {Element|jQuery} container Element to test.
 * @return {boolean}
 */
function focusInsideOrLost(container) {
	const el = container && container.jquery ? container[0] : container;
	const active = document.activeElement;
	return !active || active === document.body || (!!el && el.contains(active));
}

/**
 * Keys for elements that act as buttons (role="button") but are not <button>s: Space activates
 * links and other elements, Enter activates non-links (links handle Enter themselves).
 * Registered once for the whole page; only elements inside a player are affected.
 */
let spaceListening = false;
function spaceActivatesButtonLinks() {
	if (spaceListening) return;
	spaceListening = true;
	document.addEventListener('keydown', (event) => {
		if ((' ' !== event.key && 'Enter' !== event.key) || event.defaultPrevented || event.repeat) return;
		const el = event.target;
		if (!el || !el.matches || !el.matches('[role="button"]:not(button)')) return;
		if ('Enter' === event.key && el.matches('a[href]')) return;
		if (!el.closest('.pp-podcast, .pp-modal-window')) return;
		event.preventDefault();
		el.click();
	});
}

/**
 * "Play <title>" for a play button, from an episode title that may hold HTML entities.
 *
 * @param {string} title Episode title (HTML).
 * @return {string} Plain text, to set with textContent.
 */
function episodePlayLabel(title) {
	const text = jQuery('<div />').html(title || '').text().trim();
	return ppString('playEpisode', 'Play %s').replace('%s', text);
}

/**
 * Keyboard-focusable elements inside a container that are currently shown.
 *
 * @param {Element|jQuery} container Element to search.
 * @return {Element[]}
 */
function focusableIn(container) {
	const el = container && container.jquery ? container[0] : container;
	if (!el) return [];
	const selector = 'a[href], button, input, select, textarea, [tabindex]';
	return Array.from(el.querySelectorAll(selector)).filter((node) => {
		if (node.disabled || node.tabIndex < 0) return false;
		if (!node.getClientRects().length) return false;
		return 'hidden' !== getComputedStyle(node).visibility;
	});
}

/**
 * Name a Modern list row's play button after its episode ("Play <title>"), so each row's
 * button has its own name. Rows rendered by PHP already have it (entry-modern.php 1.0.1);
 * rows cloned in JS (load more, search results) start with the first row's name.
 *
 * @param {jQuery} entry A .pod-entry row.
 */
function nameEpisodePlay(entry) {
	if (!entry || !entry.find) return;
	const title = entry.find('.pod-entry__title').first().text().trim();
	const label = entry.find('.pod-entry__mplay .ppjs__offscreen').first();
	if (!title || !label.length) return;
	label.text(ppString('playEpisode', 'Play %s').replace('%s', title));
}

export { ppString, ensureName, blurIfPointer, syncExpanded, isKeyboardClick, popupToggle, focusIfPresent, focusInsideOrLost, spaceActivatesButtonLinks, focusableIn, nameEpisodePlay, episodePlayLabel };
