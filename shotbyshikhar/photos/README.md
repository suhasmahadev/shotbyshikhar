# Photos

Put Shikhar's real photographs here, one folder per album:

```
photos/
  Weddings/        → becomes the "Weddings" album
  Pre-wedding/
  Portraits/
  _hero/           → 5–7 strongest photos for the first-screen print stack
  _wall/           → 12–16 best photos for the wall (optional; otherwise the
                     wall takes the first two photos of each album)
  _about/          → one real portrait of Shikhar
```

- JPEG, PNG, WebP, AVIF and TIFF are accepted.
- Name files descriptively where you can (`bride-haldi-laughing.jpg`), the
  name becomes the alt text. `DSC_0421.jpg` gets a generic alt.
- Folders starting with `_` are not shown as albums.
- The build (`npm run build` in `frontend/`) converts everything to AVIF and
  WebP at 480–2400 px, converts to sRGB, applies EXIF rotation and strips GPS
  data automatically. Originals here are never served.
