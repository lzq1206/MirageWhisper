import {detect,lowLayers} from './optics.mjs';
// Empirical conditions indicator. It is not a calibrated probability.
export function layerIndex(layer) {
  if (!layer) return 0;
  if (!Number.isFinite(layer.jump) || !Number.isFinite(layer.thicknessM)) return null;
  return Math.round(100 * (0.65*Math.min(1, Math.max(0,layer.jump)/5) + 0.35*Math.min(1, Math.max(0,layer.thicknessM)/2000)));
}
export function mapDay(day,mode) {
  if (mode==='daytime') {
    if (!day.daytime.screened || day.daytime.score == null) return null;
    const layers=day.daytime.hits.flatMap(sample=>lowLayers(sample.points));
    return layers.length ? Math.max(...layers.map(layerIndex)) : 0;
  }
  const event=day[mode];
  if (event.jump == null) return null;
  const layers = detect(event.sample.points.filter(p=>p.z<=10000));
  return layers.length ? Math.max(...layers.map(layerIndex)) : 0;
}
