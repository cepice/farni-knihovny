<?php
/**
 * Plugin Name: Farní knihovna
 * Description: Vloží živý katalog Farní knihovny pomocí shortcodu [farni_knihovna]. Výška iframe se automaticky přizpůsobuje obsahu.
 * Version: 2.1.0
 */

if (!defined('ABSPATH')) {
    exit;
}

define('FARNI_KNIHOVNA_VERSION', '2.1.0');
define('FARNI_KNIHOVNA_DEFAULT_URL', 'https://farni-knihovna.capka-karel.workers.dev');

function farni_knihovna_url() {
    return untrailingslashit((string) get_option('farni_knihovna_url', FARNI_KNIHOVNA_DEFAULT_URL));
}

add_action('admin_init', static function () {
    register_setting('farni_knihovna', 'farni_knihovna_url', [
        'type' => 'string',
        'default' => FARNI_KNIHOVNA_DEFAULT_URL,
        'sanitize_callback' => static function ($value) {
            $url = esc_url_raw(trim((string) $value));
            return $url ? untrailingslashit($url) : FARNI_KNIHOVNA_DEFAULT_URL;
        },
    ]);
});

add_action('admin_menu', static function () {
    add_options_page(
        'Farní knihovna',
        'Farní knihovna',
        'manage_options',
        'farni-knihovna',
        static function () {
            ?>
            <div class="wrap">
                <h1>Farní knihovna</h1>
                <form method="post" action="options.php">
                    <?php settings_fields('farni_knihovna'); ?>
                    <table class="form-table" role="presentation">
                        <tr>
                            <th scope="row"><label for="farni_knihovna_url">Adresa katalogu</label></th>
                            <td>
                                <input name="farni_knihovna_url" id="farni_knihovna_url" type="url" class="regular-text" value="<?php echo esc_attr(farni_knihovna_url()); ?>" placeholder="<?php echo esc_attr(FARNI_KNIHOVNA_DEFAULT_URL); ?>">
                                <p class="description">Adresa Cloudflare Workeru s katalogem, bez koncového lomítka.</p>
                            </td>
                        </tr>
                    </table>
                    <?php submit_button(); ?>
                </form>
            </div>
            <?php
        }
    );
});

add_action('wp_enqueue_scripts', static function () {

    wp_register_script(
        'farni-knihovna-autosize',
        false,
        [],
        FARNI_KNIHOVNA_VERSION,
        true
    );

    wp_register_style(
        'farni-knihovna',
        false,
        [],
        FARNI_KNIHOVNA_VERSION
    );

    wp_add_inline_style(
        'farni-knihovna',
        '
.farni-knihovna-iframe {
    display: block;
    width: 100%;
    height: var(--farni-knihovna-fallback-height, 800px);
    border: 0;
    border-radius: 0 !important;
    margin-top: -80px !important;
    overflow: hidden;
}
'
    );
});

$render_farni_knihovna = static function ($attributes, $content = null, $tag = 'farni_knihovna') {

    $attributes = shortcode_atts(
        [
            'vyska' => 800,
        ],
        $attributes,
        $tag
    );

    $fallback_height = max(400, min(1600, absint($attributes['vyska'])));

    $catalog_url = farni_knihovna_url();
    $iframe_id = 'farni-knihovna-' . wp_generate_uuid4();

    $sandbox = 'allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox allow-downloads allow-modals allow-top-navigation-by-user-activation';

    $permissions = "camera 'none'; microphone 'none'; geolocation 'none'";

    wp_enqueue_style('farni-knihovna');
    wp_enqueue_script('farni-knihovna-autosize');

    $javascript = sprintf(
        '(function () {
            "use strict";

            var iframeId = %s;
            var childOrigin = %s;

            var iframe = document.getElementById(iframeId);

            if (!iframe) {
                return;
            }

            function setHeight(height) {
                height = Number(height);

                if (!Number.isFinite(height) || height <= 0) {
                    return;
                }

                /* Katalog má i přes deset tisíc pixelů, takže nízký strop
                   dřív iframe zkracoval a stránka se posouvala uvnitř iframe. */
                height = Math.max(200, Math.min(60000, Math.ceil(height)));

                iframe.style.height = height + "px";
                iframe.style.setProperty(
                    "--farni-knihovna-fallback-height",
                    height + "px"
                );
                iframe.setAttribute("height", String(height));
            }

            window.addEventListener("message", function (event) {

                /* Verify the message origin. */
                if (event.origin !== childOrigin) {
                    return;
                }

                /* Verify that this iframe sent the message. */
                if (event.source !== iframe.contentWindow) {
                    return;
                }

                var data = event.data;

                if (!data || data.type !== "farni-knihovna:resize") {
                    return;
                }

                setHeight(data.height);
            });

            /* Ask the embedded application to send its current height. */
            iframe.addEventListener("load", function () {
                iframe.contentWindow.postMessage(
                    {
                        type: "farni-knihovna:resize-request"
                    },
                    childOrigin
                );
            });

        })();',
        wp_json_encode($iframe_id),
        wp_json_encode($catalog_url)
    );

    wp_add_inline_script(
        'farni-knihovna-autosize',
        $javascript,
        'after'
    );

    return sprintf(
        '<iframe id="%1$s" class="farni-knihovna-iframe" src="%2$s" title="Farní knihovna" loading="lazy" height="%3$d" sandbox="%4$s" allow="%5$s" referrerpolicy="no-referrer" style="--farni-knihovna-fallback-height:%3$dpx"></iframe>',
        esc_attr($iframe_id),
        esc_url($catalog_url . '/?embed=1'),
        $fallback_height,
        esc_attr($sandbox),
        esc_attr($permissions)
    );
};

add_shortcode('farni_knihovna', $render_farni_knihovna);
add_shortcode('moje_knihovna', $render_farni_knihovna);
