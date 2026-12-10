<?php
/**
 * Escape data and prepare to send to frontend.
 *
 * @link       https://www.vedathemes.com
 * @since      1.0.0
 *
 * @package    Podcast_Player
 * @subpackage Podcast_Player/Helper
 */

namespace Podcast_Player\Helper\Feed;

use Podcast_Player\Helper\Functions\Getters as Get_Fn;
use Podcast_Player\Helper\Core\Singleton;

/**
 * Escape data and prepare to send to frontend.
 *
 * @package    Podcast_Player
 * @subpackage Podcast_Player/Helper
 * @author     vedathemes <contact@easypodcastpro.com>
 */
class Prepare_Front_New extends Singleton {

	/**
	 * Constructor method.
	 *
	 * @since  3.3.0
	 *
	 * @param array $data Fetched feed data to be sent to frontend.
	 */
	public function init( $data ) {
		$items = $data['items'];
		array_walk(
			$items,
			function ( &$item, $key ) {
				$item = $this->resolve_media_source( $item );
				if ( isset( $item['date'] ) ) {
					$item['timestamp'] = $this->timestamp( $item['date'] );
					$item['date']      = $this->date( $item['date'] );
				}
			}
		);
		$data['items'] = $items;
		unset( $data['legacy_key_by_uid'] );
		return $data;
	}

	/**
	 * Resolve the active media source for frontend playback.
	 *
	 * @since 8.2.0
	 *
	 * @param array $item Feed item data.
	 * @return array
	 */
	private function resolve_media_source( $item ) {
		if ( empty( $item['media_sources'] ) || ! is_array( $item['media_sources'] ) ) {
			$item['is_hls']      = Get_Fn::is_hls_source( isset( $item['src'] ) ? $item['src'] : '' ) ? 1 : 0;
			$item['source_mime'] = '';
			return $item;
		}

		$primary = $this->get_primary_source( $item );
		$source  = $primary;

		if ( ! empty( $primary ) && 'hls' === $primary['format'] ) {
			$source = $primary;
		} elseif ( 'yes' === Get_Fn::get_plugin_option( 'prefer_hls_streams' ) ) {
			$hls = $this->get_preferred_hls_source( $item['media_sources'] );
			if ( ! empty( $hls ) ) {
				$source = $hls;
			}
		}

		if ( empty( $source['url'] ) ) {
			unset( $item['media_sources'] );
			return $item;
		}

		$item['src']           = $source['url'];
		$item['mediatype']     = ! empty( $source['media_type'] ) ? $source['media_type'] : Get_Fn::get_media_type( $source['url'], isset( $source['type'] ) ? $source['type'] : '' );
		$item['source_mime']   = isset( $source['type'] ) ? $source['type'] : '';
		$item['source_format'] = isset( $source['format'] ) ? $source['format'] : '';
		$item['is_hls']        = isset( $source['format'] ) && 'hls' === $source['format'] ? 1 : 0;

		// Episodes with video get one more key; audio-only episodes stay exactly as before.
		$media = $this->get_media_set( $item['media_sources'], $source );
		if ( ! empty( $media ) ) {
			$item['media'] = $media;
		}
		unset( $item['media_sources'] );

		return $item;
	}

	/**
	 * The episode's audio and video, for players that offer Listen / Watch.
	 *
	 * Only for episodes with video: `{ audio: {url, type, hls} | null, video: {url, type, hls,
	 * height?, fallbackUrl?}, primary: 'audio'|'video' }`. Otherwise null, so audio-only
	 * episodes keep exactly today's data.
	 *
	 * - Video prefers HLS, with the first video file as its fallback.
	 * - Audio is the first audio file, or the preferred HLS audio when "Prefer HLS streams" is
	 *   on (or when there is no audio file).
	 * - Primary is the kind of the file `src` plays: the feed's main file, or the preferred HLS
	 *   stream, so "Prefer HLS streams" keeps showing an HLS video first (decision P3).
	 *
	 * Ported from: universal-pp/apps/api/app/Feeds/Parsing/FeedParser.php#get_item_media_set
	 *
	 * @since 8.5.0
	 *
	 * @param array $sources  The episode's media sources (escaped for output).
	 * @param array $selected The source `src` plays.
	 * @return array|null
	 */
	private function get_media_set( $sources, $selected ) {
		$main       = array();
		$alternates = array();
		foreach ( $sources as $index => $raw ) {
			$source = $this->classify_source( $raw );
			if ( null === $source ) {
				continue;
			}
			$source['raw'] = $raw;
			if ( isset( $raw['rel'] ) && 'enclosure' === $raw['rel'] ) {
				$main[] = $source;
			} else {
				// Default alternates first, then feed order.
				$alternates[] = array( empty( $raw['default'] ) ? 1 : 0, $index, $source );
			}
		}
		usort(
			$alternates,
			function ( $a, $b ) {
				return $a[0] !== $b[0] ? $a[0] - $b[0] : $a[1] - $b[1];
			}
		);
		$all = $main;
		foreach ( $alternates as $alternate ) {
			$all[] = $alternate[2];
		}

		$audio_file = null;
		$video_file = null;
		$audio_hls  = array();
		$video_hls  = array();
		foreach ( $all as $source ) {
			if ( 'audio' === $source['kind'] ) {
				if ( $source['hls'] ) {
					$audio_hls[] = $source['raw'];
				} elseif ( null === $audio_file ) {
					$audio_file = $source;
				}
			} elseif ( $source['hls'] ) {
				$video_hls[] = $source['raw'];
			} elseif ( null === $video_file ) {
				$video_file = $source;
			}
		}

		$video = $video_file;
		if ( ! empty( $video_hls ) ) {
			$video = $this->classify_source( $this->get_preferred_hls_source( $video_hls ) );
			if ( null !== $video_file ) {
				$video['fallbackUrl'] = $video_file['url'];
			}
		}
		if ( null === $video ) {
			return null;
		}

		$audio = $audio_file;
		if ( ! empty( $audio_hls ) && ( null === $audio || 'yes' === Get_Fn::get_plugin_option( 'prefer_hls_streams' ) ) ) {
			$audio = $this->classify_source( $this->get_preferred_hls_source( $audio_hls ) );
		}

		$playing = $this->classify_source( $selected );
		$primary = null !== $audio && ( null === $playing || 'audio' === $playing['kind'] ) ? 'audio' : 'video';

		$video_part = array(
			'url'  => $video['url'],
			'type' => $video['type'],
			'hls'  => $video['hls'],
		);
		if ( $video['height'] > 0 ) {
			$video_part['height'] = $video['height'];
		}
		if ( ! empty( $video['fallbackUrl'] ) ) {
			$video_part['fallbackUrl'] = $video['fallbackUrl'];
		}

		return array(
			'audio'   => null === $audio ? null : array(
				'url'  => $audio['url'],
				'type' => $audio['type'],
				'hls'  => $audio['hls'],
			),
			'video'   => $video_part,
			'primary' => $primary,
		);
	}

	/**
	 * Audio or video, by the hosted player's rules (decision P7). Used only for `media`:
	 * `mediatype` and the `podcast_player_media_type` filter keep their own rules.
	 *
	 * - HLS: a `.m3u8` path or an HLS type, including the malformed `application.x-mpegURL`.
	 *   It is video unless typed as an audio playlist with no height (a height means video).
	 * - An audio extension or type is audio, even when typed as video (an MP3 typed video/mp4).
	 * - Else a video type or extension is video.
	 *
	 * Ported from: universal-pp/apps/api/app/Feeds/Parsing/FeedValues.php#source
	 *
	 * @since 8.5.0
	 *
	 * @param array $source A media source (url, type, format, height).
	 * @return array|null `{kind, url, type, hls, height}`, or null when neither.
	 */
	private function classify_source( $source ) {
		$url = isset( $source['url'] ) ? (string) $source['url'] : '';
		if ( '' === $url ) {
			return null;
		}
		$mime   = strtolower( trim( isset( $source['type'] ) ? (string) $source['type'] : '' ) );
		$height = isset( $source['height'] ) ? absint( $source['height'] ) : 0;
		$path   = wp_parse_url( html_entity_decode( $url ), PHP_URL_PATH );
		$ext    = is_string( $path ) ? strtolower( pathinfo( $path, PATHINFO_EXTENSION ) ) : '';

		$hls_types   = array( 'application/x-mpegurl', 'application/vnd.apple.mpegurl', 'application.x-mpegurl', 'audio/x-mpegurl', 'audio/mpegurl', 'video/x-mpegurl', 'video/mpegurl' );
		$audio_types = array(
			'mp3'  => 'audio/mpeg',
			'm4a'  => 'audio/mp4',
			'aac'  => 'audio/aac',
			'ogg'  => 'audio/ogg',
			'oga'  => 'audio/ogg',
			'wav'  => 'audio/wav',
			'flac' => 'audio/flac',
			'opus' => 'audio/opus',
		);
		$video_types = array(
			'mp4'  => 'video/mp4',
			'm4v'  => 'video/x-m4v',
			'mov'  => 'video/quicktime',
			'webm' => 'video/webm',
		);

		$is_hls = 'm3u8' === $ext || in_array( $mime, $hls_types, true ) || ( isset( $source['format'] ) && 'hls' === $source['format'] );
		if ( $is_hls ) {
			$audio = 0 === $height && in_array( $mime, array( 'audio/x-mpegurl', 'audio/mpegurl' ), true );
			return array(
				'kind'   => $audio ? 'audio' : 'video',
				'url'    => $url,
				'type'   => $audio ? $mime : 'application/x-mpegurl',
				'hls'    => true,
				'height' => $height,
			);
		}

		$declared = preg_match( '#^(audio|video)/[a-z0-9.+-]+$#', $mime ) ? $mime : '';
		if ( 0 === strpos( $mime, 'audio/' ) || isset( $audio_types[ $ext ] ) ) {
			return array(
				'kind'   => 'audio',
				'url'    => $url,
				'type'   => 0 === strpos( $declared, 'audio/' ) ? $declared : ( isset( $audio_types[ $ext ] ) ? $audio_types[ $ext ] : '' ),
				'hls'    => false,
				'height' => 0,
			);
		}
		if ( 0 === strpos( $mime, 'video/' ) || isset( $video_types[ $ext ] ) ) {
			return array(
				'kind'   => 'video',
				'url'    => $url,
				'type'   => 0 === strpos( $declared, 'video/' ) ? $declared : ( isset( $video_types[ $ext ] ) ? $video_types[ $ext ] : '' ),
				'hls'    => false,
				'height' => $height,
			);
		}

		return null;
	}

	/**
	 * Get primary enclosure source from item sources.
	 *
	 * @since 8.2.0
	 *
	 * @param array $item Feed item data.
	 * @return array
	 */
	private function get_primary_source( $item ) {
		foreach ( $item['media_sources'] as $source ) {
			if ( isset( $source['rel'] ) && 'enclosure' === $source['rel'] ) {
				return $source;
			}
		}

		foreach ( $item['media_sources'] as $source ) {
			if ( ! empty( $source['url'] ) && isset( $item['src'] ) && $source['url'] === $item['src'] ) {
				return $source;
			}
		}

		return reset( $item['media_sources'] );
	}

	/**
	 * Get preferred HLS source from available media sources.
	 *
	 * @since 8.2.0
	 *
	 * @param array $sources Available media sources.
	 * @return array
	 */
	private function get_preferred_hls_source( $sources ) {
		$hls_sources = array_values(
			array_filter(
				$sources,
				function ( $source ) {
					return isset( $source['format'] ) && 'hls' === $source['format'];
				}
			)
		);

		if ( empty( $hls_sources ) ) {
			return array();
		}

		$locale = function_exists( 'get_locale' ) ? strtolower( str_replace( '_', '-', get_locale() ) ) : '';
		usort(
			$hls_sources,
			function ( $a, $b ) use ( $locale ) {
				$a_default = ! empty( $a['default'] ) ? 1 : 0;
				$b_default = ! empty( $b['default'] ) ? 1 : 0;
				if ( $a_default !== $b_default ) {
					return $b_default - $a_default;
				}

				$a_lang = ! empty( $a['lang'] ) && $locale && 0 === strpos( $locale, strtolower( $a['lang'] ) ) ? 1 : 0;
				$b_lang = ! empty( $b['lang'] ) && $locale && 0 === strpos( $locale, strtolower( $b['lang'] ) ) ? 1 : 0;
				if ( $a_lang !== $b_lang ) {
					return $b_lang - $a_lang;
				}

				$a_quality = max( absint( isset( $a['height'] ) ? $a['height'] : 0 ), absint( isset( $a['bitrate'] ) ? $a['bitrate'] : 0 ) );
				$b_quality = max( absint( isset( $b['height'] ) ? $b['height'] : 0 ), absint( isset( $b['bitrate'] ) ? $b['bitrate'] : 0 ) );
				return $b_quality - $a_quality;
			}
		);

		return reset( $hls_sources );
	}

	/**
	 * Escape feed item date.
	 *
	 * @since  3.3.0
	 *
	 * @param string|Array $val Feed item date.
	 */
	public function date( $val ) {
		$timezone = Get_Fn::get_plugin_option( 'timezone' );
		$date     = is_array( $val ) ? $val['date'] : $val;
		$date     = $date ? $date : 0;
		$offset   = is_array( $val ) ? $val['offset'] : 0;

		if ( 'local' === $timezone ) {
			return date_i18n( get_option( 'date_format' ), $date + 60 * 60 * get_option( 'gmt_offset' ) );
		} elseif ( 'feed' === $timezone ) {
			return date_i18n( get_option( 'date_format' ), $date + $offset );
		} else {
			return date_i18n( get_option( 'date_format' ), $date );
		}
	}

	/**
	 * Escape feed item date.
	 *
	 * @since  6.7.0
	 *
	 * @param string|Array $val Feed item date.
	 */
	public function timestamp( $val ) {
		$timezone = Get_Fn::get_plugin_option( 'timezone' );
		$date     = is_array( $val ) ? $val['date'] : $val;
		$date     = $date ? $date : 0;
		$offset   = is_array( $val ) ? $val['offset'] : 0;

		if ( 'local' === $timezone ) {
			return $date + 60 * 60 * get_option( 'gmt_offset' );
		} elseif ( 'feed' === $timezone ) {
			return $date + $offset;
		} else {
			return $date;
		}
	}
}
