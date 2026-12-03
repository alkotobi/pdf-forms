# Coordinates

The single source of truth is `web/src/pdf/coords.ts`. Nothing else may
re-implement these transforms.

## Spaces

| Space | Origin | Units | Rotation applied | Where |
|---|---|---|---|---|
| Normalized displayed | top-left | `0..1` | yes (what the user sees) | `Field.rect`, overlays |
| Displayed points | top-left | PDF points | yes | overlay math (`rect * page.width`) |
| PDF user space | bottom-left | PDF points | no | pdf-lib widgets |

`PageMeta` carries exactly what is needed to move between them:

```ts
interface PageMeta {
  index: number;
  width: number;   // displayed width  (rotated)
  height: number;  // displayed height (rotated)
  crop: Box;       // unrotated CropBox, PDF points
  rotation: Rotation;
}
```

## Stored invariant

**A field rectangle is always normalized to the displayed page**: `x, y, w, h`
in `[0..1]`, origin top-left, after CropBox and rotation. Moving, resizing,
zooming, and scrolling only change normalized numbers.

Overlay placement:

```ts
left = field.rect.x * page.width;
top  = field.rect.y * page.height;
width  = field.rect.w * page.width;
height = field.rect.h * page.height;
```

## Export transform

`normalizedToPdfRect(rect, crop, rotation)`:

1. Convert normalized corners to displayed points using the **rotated** size.
2. Map both corners into unrotated CropBox-relative coordinates
   (`displayedPointToUnrotated`).
3. Normalize to a positive rectangle (`min`, `abs`).
4. Flip the vertical axis and add the CropBox offset:
   `X = crop.x + x`, `Y = crop.y + crop.height - (y + h)`.

`pdfRectToNormalized` is the exact inverse and is used when importing or
validating existing widgets.

### Rotation map (CropBox-relative)

For a point `(x, y)` with displayed size `(W, H)`:

| Rotation | displayed → unrotated |
|---|---|
| 0 | `(x, y)` |
| 90 | `(y, H - x)` |
| 180 | `(W - x, H - y)` |
| 270 | `(W - y, x)` |

The inverse uses the same table with axes swapped appropriately; it lives in
the same file.

## pdf-lib border compensation

pdf-lib's `PDFTextField.addToPage` computes an annotation rect of
`width + borderWidth` and shifts it by `borderWidth / 2` (see
`rotateRectangle`). `export.ts` passes `x + bw/2`, `y + bw/2`, `w - bw`,
`h - bw` with `bw = 1` so the **outer** widget rectangle equals the editor
rectangle exactly. `web/test/export.test.ts` asserts this for every rotation
and a CropBox offset.

## Testing rules

- Every supported rotation (0/90/180/270) needs a normalized → PDF → normalized
  round-trip case.
- CropBox offsets must be non-zero in at least one fixture.
- Use `toBeCloseTo`; PDF floats are not exact.
- If a field is visually off, fix `coords.ts` and add a failing regression test.
  Never nudge an individual component or exporter call.
