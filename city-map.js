// Map style and geographic data match WeatherWhisper's SparkMap.
const style = {
  version: 8,
  sources: {
    world: {type: 'geojson', data: './data/map/world_china_pov.geojson'},
    provinces: {type: 'geojson', data: './data/map/china_provinces.geojson'},
  },
  layers: [
    {id:'ocean-bg', type:'background', paint:{'background-color':'#e6eef6'}},
    {id:'world-land', type:'fill', source:'world', filter:['==',['get','kind'],'country'], paint:{'fill-color':'#f9fbfd'}},
    {id:'china-provinces-border', type:'line', source:'provinces', minzoom:2.6, paint:{'line-color':'#dbe3ee','line-width':0.75}},
    {id:'world-country-borders', type:'line', source:'world', filter:['==',['get','kind'],'country'], paint:{'line-color':'#94a3b8','line-width':['interpolate',['linear'],['zoom'],1,0.7,5,1.25]}},
    {id:'china-ten-dash-line', type:'line', source:'world', filter:['==',['get','kind'],'ten_dash_line'], paint:{'line-color':'#64748b','line-width':['interpolate',['linear'],['zoom'],1,1.2,5,1.8]}},
  ],
};

let map, markers = [], snapshot;
export function updateCityMap(data) {
  snapshot = data;
  if (!map || !map.loaded()) return;
  markers.forEach(marker=>marker.remove());
  markers = data.cities.map(city=>{
    const value = data.values.get(city.id);
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'city-map-dot';
    button.classList.toggle('selected',city.id===data.selected);
    button.style.backgroundColor = value == null ? '#94a3b8' : color(value,data.mode);
    const label = value == null ? '无预报数据' : `条件指数 ${value} / 100 · ${data.provenance?.get(city.id) || '区域近似'}`;
    button.setAttribute('aria-label',`${city.province || ''}${city.name}，${label}，选择城市`);
    button.title = `${city.province || ''}${city.name} · ${label}`;
    button.addEventListener('click',()=>data.select(city.id));
    const marker = new maplibregl.Marker({element:button}).setLngLat([city.lon,city.lat]).addTo(map);
    button.setAttribute('aria-label',`${city.province || ''}${city.name}，${label}，选择城市`);
    return marker;
  });
}
function color(value,mode) {
  const t = Math.min(1,Math.max(0,value/100));
  const stops = [[255,225,72],[255,179,30],[245,117,21],[221,63,24],[168,17,25]];
  const index = Math.min(3,Math.floor(t*4)), mix = t*4-index;
  return `rgb(${stops[index].map((v,i)=>Math.round(v+(stops[index+1][i]-v)*mix)).join(',')})`;
}
export function openCityMap() {
  if (!map) {
    if (!window.maplibregl) throw new Error('地图组件不可用');
    map = new maplibregl.Map({container:'cityMap', style, center:[104.5,30], zoom:3.1, attributionControl:false});
    map.fitBounds([[73,3],[135,54]], {padding:18,maxZoom:3.1,duration:0});
    map.addControl(new maplibregl.NavigationControl({showCompass:false}), 'top-right');
    map.on('load',()=>{ if(snapshot) updateCityMap(snapshot); });
    map.on('error',()=>{ document.getElementById('mapError').hidden = false; });
  } else map.resize();
}

// Center filtered results so the matching marker remains reachable on small screens.
export function focusCity(city) {
  if (map) map.easeTo({center:[city.lon,city.lat],zoom:Math.max(map.getZoom(),4.5),duration:300});
}
