"""Compare the offline R07 shell with the verified prototype in the same browser.

Requires Python Playwright, Pillow and Chromium. Run against a local Next build.
"""
import argparse
import hashlib
import io
import json
from pathlib import Path

from PIL import Image, ImageChops, ImageDraw
from playwright.sync_api import sync_playwright

PROTOTYPE_SHA = "519e41abbf21004b1029774c1950cddf10073d8860136394d101ad72ffb60211"
VIEWS = {
    "landing": "",
    "trade": "trade",
    "markets": "markets",
    "vaults": "vaults",
    "protocol": "risk",
    "dropdown": "trade",
    "short": "trade",
    "closing": "risk",
}
VIEWPORTS = [(1440, 900), (1280, 720), (390, 844)]


def capture(page, view, route):
    if route:
        page.locator(f'[data-view="{route}"]').click()
    if view == "dropdown":
        page.locator("#marketTrigger").click()
    if view == "short":
        page.locator("#marketTrigger").click()
        page.locator("#search").fill("wif")
        page.get_by_role("button", name="Select WIF").click()
        page.locator("#levSlider").fill("5")
        page.locator("#short").click()
        page.locator("#marketTrigger").focus()
    if view == "closing":
        page.locator(".closing-cta").scroll_into_view_if_needed()

    page.mouse.move(0, 0)
    canvas = "#chart" if route == "trade" else "#dots" if view == "landing" else ".page-hero canvas"
    if view == "closing":
        canvas = ".closing-cta canvas"
    selector = f"#{route or 'landing'} {canvas}"
    page.wait_for_function(
        """selector => {
          const canvas = document.querySelector(selector);
          return canvas.width === Math.round(canvas.getBoundingClientRect().width * devicePixelRatio)
            && canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height)
              .data.some((value, index) => index % 4 === 3 && value > 0);
        }""",
        arg=selector,
    )
    full_page = view == "protocol" or (view == "landing" and page.viewport_size["width"] == 390)
    if full_page and view == "landing":
        page.locator(".landing-editorial").scroll_into_view_if_needed()
        page.locator(".landing-editorial canvas").evaluate(
            """canvas => new Promise(resolve => requestAnimationFrame(resolve))"""
        )
        page.evaluate("window.scrollTo(0, 0)")
    return Image.open(io.BytesIO(page.screenshot(full_page=full_page))).convert("RGB")


def compare(reference, actual, path, approved=None):
    width = max(reference.width, actual.width, approved.width if approved else 0)
    height = max(reference.height, actual.height)
    reference_canvas = Image.new("RGB", (width, height))
    actual_canvas = Image.new("RGB", (width, height))
    reference_canvas.paste(reference, (0, 0))
    actual_canvas.paste(actual, (0, 0))
    delta = ImageChops.difference(reference_canvas, actual_canvas)
    red, green, blue = delta.split()
    channel_max = ImageChops.lighter(ImageChops.lighter(red, green), blue)
    changed = sum(channel_max.histogram()[9:])
    panels = [("Verified prototype · same browser", reference), ("Next.js R07", actual)]
    if approved:
        panels.insert(0, ("Approved ZIP · reference capture", approved))
    gap = 8
    label_height = 26
    composite = Image.new("RGB", (width * len(panels) + gap * (len(panels) - 1), max(image.height for _, image in panels) + label_height), "#151517")
    draw = ImageDraw.Draw(composite)
    for index, (label, image) in enumerate(panels):
        x = index * (width + gap)
        draw.text((x + 8, 7), label, fill="#f5f5f5")
        composite.paste(image, (x, label_height))
    composite.save(path, optimize=True)
    return {
        "reference": list(reference.size),
        "next": list(actual.size),
        "pixels_delta_gt_8_pct": round(100 * changed / (width * height), 4),
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("reference", type=Path, help="Verified original dardo-ui-v7 directory")
    parser.add_argument("url", help="Local Next server URL")
    parser.add_argument("output", type=Path)
    parser.add_argument("--chromium", default="/usr/bin/chromium")
    parser.add_argument("--max-difference", type=float, default=0.02,
                        help="maximum percentage of pixels with channel delta above 8")
    args = parser.parse_args()
    prototype = (args.reference / "prototype.html").read_bytes()
    if hashlib.sha256(prototype).hexdigest() != PROTOTYPE_SHA:
        parser.error("prototype.html does not match the approved R07 hash")

    approved_files = {
        (1440, "landing"): "landing.png",
        (1440, "trade"): "terminal.png",
        (1440, "markets"): "markets.png",
        (1440, "vaults"): "vaults.png",
        (1440, "protocol"): "how-it-works.png",
        (1440, "dropdown"): "markets-dropdown.png",
        (1440, "closing"): "closing-cta.png",
        (390, "landing"): "mobile-landing.png",
        (1280, "short"): "terminal-1280.png",
    }
    args.output.mkdir(parents=True, exist_ok=True)
    stats = {}
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(executable_path=args.chromium, args=["--no-sandbox"])
        for width, height in VIEWPORTS:
            context = browser.new_context(viewport={"width": width, "height": height}, reduced_motion="reduce")
            for view, route in VIEWS.items():
                if view in {"dropdown", "closing"} and width != 1440:
                    continue
                if view == "short" and width != 1280:
                    continue
                baseline, port = context.new_page(), context.new_page()
                baseline.set_content(prototype.decode())
                port.goto(args.url)
                reference = capture(baseline, view, route)
                actual = capture(port, view, route)
                name = f"{width}x{height}-{view}"
                original = approved_files.get((width, view))
                approved = Image.open(args.reference / original).convert("RGB") if original else None
                stats[name] = compare(reference, actual, args.output / f"{name}.png", approved)
                print(name, stats[name], flush=True)
                baseline.close()
                port.close()
            context.close()
        browser.close()
    (args.output / "pixel-comparison.json").write_text(json.dumps(stats, indent=2) + "\n")
    failures = [name for name, result in stats.items()
                if result["reference"] != result["next"]
                or result["pixels_delta_gt_8_pct"] > args.max_difference]
    if failures:
        raise SystemExit("Visual tolerance exceeded: " + ", ".join(failures))
    print(f"PASS: {len(stats)} comparisons within {args.max_difference}%")


if __name__ == "__main__":
    main()
