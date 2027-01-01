# Pose Coach

A camera page that shows you a pose and takes the photo for you.

- **Red**: your pose does not match yet. One hint at a time tells you what to fix.
- **Green**: you match. Hold still for 0.8 seconds and the photo is taken automatically.

There are 22 poses. Use the menu at the top to pick where you are (Beach, Mountain, City street,
Landmark, Wall, Stairs, Café or indoors, Park) or a style (Photo, Gym, Dance, Yoga). Either mirror image of a pose counts. If you are stuck for 8 seconds, the match
gets a little easier. Video is processed in the browser and photos are not uploaded. An internet
connection is needed to load the pose model.

## Run it

```
python3 -m http.server 8000
```

Open http://localhost:8000. To use it on a phone, host it on an `https://` address (GitHub Pages
works), because browsers block the camera on plain `http://`.

## Change it

Poses are the `POSES` list in `pose.js`, and `PLACES` says which suit each location. Match strictness (`GREEN_AT`) and hold time (`HOLD_MS`)
are in the same file.

Run the tests with `node --test`.
