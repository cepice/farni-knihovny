/* Vložený katalog v iframe hlásí rodičovské stránce svou výšku.
   Na samostatné stránce (mimo iframe) skript nic nedělá. */
(function () {
    "use strict";

    if (window.parent === window) return;

    var lastHeight = 0;
    var scheduled = false;
    var checkInterval = null;
    var resizeObserver = null;
    var mutationObserver = null;

    function getContentHeight() {
        var body = document.body;

        if (!body) return 0;

        // The root element is at least as tall as the iframe viewport.
        // Measure the content so a shorter page can shrink the iframe.
        return Math.max(
            body.scrollHeight,
            body.offsetHeight
        );
    }

    function sendHeight() {
        scheduled = false;

        var height = getContentHeight();

        if (height <= 0 || height === lastHeight) return;

        lastHeight = height;

        window.parent.postMessage({
            type: "farni-knihovna:resize",
            height: height
        }, "*");
    }

    // Schedule a height check, avoiding excessive messages.
    function scheduleHeightCheck() {
        if (scheduled) return;

        scheduled = true;

        requestAnimationFrame(function () {
            requestAnimationFrame(sendHeight);
        });
    }

    // Observe changes to element dimensions.
    function observeElement(element) {
        if (!resizeObserver || !element) return;

        resizeObserver.observe(element);
    }

    // Observe all current and newly added elements.
    function observeImages(root) {
        if (!root || !resizeObserver) return;

        if (root.tagName === "IMG") {
            observeElement(root);
        }

        if (root.querySelectorAll) {
            root.querySelectorAll("img").forEach(observeElement);
        }
    }

    // ResizeObserver catches layout and dimension changes.
    if ("ResizeObserver" in window) {
        resizeObserver = new ResizeObserver(scheduleHeightCheck);

        function observeDocument() {
            observeElement(document.documentElement);
            observeElement(document.body);

            if (document.body) {
                document.body.querySelectorAll("*").forEach(observeElement);
            }
        }

        if (document.readyState === "loading") {
            document.addEventListener("DOMContentLoaded", observeDocument);
        } else {
            observeDocument();
        }
    }

    // MutationObserver catches AJAX, DOM changes and attribute changes.
    mutationObserver = new MutationObserver(function (mutations) {
        mutations.forEach(function (mutation) {
            mutation.addedNodes.forEach(function (node) {
                if (node.nodeType === Node.ELEMENT_NODE) {
                    observeImages(node);
                    observeElement(node);
                }
            });
        });

        scheduleHeightCheck();
    });

    function startMutationObserver() {
        mutationObserver.observe(document.documentElement, {
            subtree: true,
            childList: true,
            attributes: true,
            characterData: true
        });
    }

    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", startMutationObserver);
    } else {
        startMutationObserver();
    }

    // Image loading, including lazy-loaded images.
    document.addEventListener("load", function (event) {
        if (event.target && event.target.tagName === "IMG") {
            scheduleHeightCheck();

            // Allow the browser to apply the final image dimensions.
            requestAnimationFrame(scheduleHeightCheck);
        }
    }, true);

    document.addEventListener("error", function (event) {
        if (event.target && event.target.tagName === "IMG") {
            scheduleHeightCheck();
        }
    }, true);

    // Background images and other resource loading.
    window.addEventListener("load", scheduleHeightCheck);
    window.addEventListener("pageshow", scheduleHeightCheck);

    // Web fonts can change text wrapping and page height.
    if (document.fonts) {
        document.fonts.ready.then(scheduleHeightCheck);
        document.fonts.addEventListener("loadingdone", scheduleHeightCheck);
        document.fonts.addEventListener("loadingerror", scheduleHeightCheck);
    }

    // Detect viewport changes.
    window.addEventListener("resize", scheduleHeightCheck);
    window.addEventListener("orientationchange", scheduleHeightCheck);

    // Detect transitions and animations that may affect layout.
    document.addEventListener("transitionend", scheduleHeightCheck, true);
    document.addEventListener("animationend", scheduleHeightCheck, true);

    // Respond to explicit requests from the parent iframe.
    window.addEventListener("message", function (event) {
        if (
            event.data &&
            event.data.type === "farni-knihovna:resize-request"
        ) {
            lastHeight = 0;
            scheduleHeightCheck();
        }
    });

    // Initial measurements.
    scheduleHeightCheck();

    // Additional checks after browser rendering and resource loading.
    [100, 300, 500, 1000, 2000, 4000].forEach(function (delay) {
        setTimeout(scheduleHeightCheck, delay);
    });

    // Fallback: catches changes that observers might miss.
    // Only sends messages when the actual height changes.
    checkInterval = setInterval(scheduleHeightCheck, 500);

})();
