# Pose Coach

A camera page that shows you a pose and takes the photo for you.

- **Red**: your pose does not match yet. One hint at a time tells you what to fix.
- **Green**: you match. Hold still for 0.8 seconds and the photo is taken automatically.

The Pose ideas panel shows cards to choose from: tap one to use it, Refresh for more, or No pose to
shoot freely. There are 70 poses for any age, body or gender: matching uses the
direction of your arms and legs, not your size, and Gentle poses avoid deep bends and balancing. Copy a photo turns a
photo you saved, from Pinterest for example, into a pose to copy; it is read on your device and not
uploaded or kept after you close the page. Each place has five made for
it, with a styling tip. The app detects where you are and suggests poses for that place: Beach,
Mountain, City street, Landmark, Wall, Stairs, Café or indoors, or Park. Until it is sure, it shows
general photo poses. You can also pick the place, or a style (Photo, Selfie, Gym, Dance, Yoga), from the menu. Either mirror image of a pose counts. If you are stuck for 8 seconds, the match
gets a little easier. Video is processed in the browser and photos are not uploaded. An internet
connection is needed to load the pose model.

## Run it

```
python3 -m http.server 8000
```

Open http://localhost:8000. To use it on a phone, host it on an `https://` address (GitHub Pages
works), because browsers block the camera on plain `http://`.

## How place detection works

Once a second, a small image model (MobileNetV3, about 4 MB) describes the camera picture, and the
weights in `place-model.js` turn that into a score for each place. They were trained on 3,600
[Open Images](https://storage.googleapis.com/openimages/web/index.html) photos (labels CC BY 4.0).

On 861 other Open Images photos it was sure about 76% of them, and right on 93% of those. When it is
not sure, the app does not guess. Wall and Stairs are the weakest places. It picks the closest of
these eight, so somewhere else entirely can be mislabelled; choose from the menu if so.

## Change it

Poses for each location are in `PLACES` in `pose.js`, and the general ones are in `POSES`. The
line drawings are generated from the same numbers in `figure.js`. Match strictness (`GREEN_AT`) and hold time (`HOLD_MS`)
are in the same file.

Run the tests with `node --test`.
