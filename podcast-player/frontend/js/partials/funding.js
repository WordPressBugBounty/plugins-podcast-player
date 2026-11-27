/**
 * Podcasting 2.0 funding links (podcast:funding) in an episode's show notes.
 *
 * The data comes from the server already escaped for HTML (esc_url keys,
 * esc_html labels), as the episode description does, so it is assembled into
 * markup the same way. The fallback label is escaped here.
 */
import { ppString } from './a11y';

const escapeHtml = (text) => String(text).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#039;' })[c]);

/**
 * Markup for funding links. A link keeps the podcaster's label from the feed;
 * one without a label shows `fallback`.
 *
 * @param {Object} links    Link URL => label (escaped). Arrays (empty) are ignored.
 * @param {string} fallback Escaped text for links without a label.
 * @return {string}
 */
function fundingLinks(links, fallback) {
	if (!links || 'object' !== typeof links || Array.isArray(links)) return '';
	return Object.keys(links)
		.filter((url) => /^https?:\/\//i.test(url))
		.map((url) => {
			const label = 'string' === typeof links[url] ? links[url].trim() : '';
			return '<a class="pp-funding__link" href="' + url + '" target="_blank" rel="noopener noreferrer">' + (label || fallback) + '</a>';
		})
		.join('');
}

/**
 * Show the episode's own funding links, or else the show's, in show notes.
 *
 * @param {jQuery} scope   Element holding .episode-single__wrapper (episode panel or aux window).
 * @param {Object} details Episode data.
 * @param {Object} rdata   Player render data (funding, hdfund).
 * @param {boolean} hidden Whether episode text content is hidden.
 */
function updateEpisodeFunding(scope, details, rdata, hidden) {
	if (!scope || !scope.length) return;
	const wrapper = scope.find('.episode-single__wrapper').addBack('.episode-single__wrapper').first();
	if (!wrapper.length) return;
	let box = wrapper.find('.episode-single__funding');
	const own = details ? fundingLinks(details.funding, escapeHtml(ppString('supportEpisode', 'Support this episode'))) : '';
	const markup = !rdata || rdata.hdfund || hidden ? '' : (own || fundingLinks(rdata.funding, escapeHtml(ppString('supportShow', 'Support the show'))));
	if (!box.length) {
		// Template overrides from before this feature have no container.
		if (!markup) return;
		box = jQuery('<div />', { class: 'pp-funding episode-single__funding' }).appendTo(wrapper);
	}
	box.html(markup);
	box.prop('hidden', !markup);
}

export { fundingLinks, updateEpisodeFunding };
