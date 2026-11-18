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

export { ppString, ensureName, blurIfPointer, syncExpanded };
