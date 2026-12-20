# Field notes
A weekend in the high desert

---

## The route

1. Watch **sunrise** at Keys View
2. Hike through *Hidden Valley*
3. Catch sunset at Cap Rock

---

## What to pack

The desert cools quickly after sunset.

- Water and snacks
- A paper map
- A GPS with an offline `.gpx` route

---

## Trail log

```javascript
const trails = ["Hidden Valley", "Cap Rock"];

function printRoute(stops) {
  stops.forEach((stop, i) => {
    console.log(i + 1, stop);
  });
}

printRoute(trails);
```
