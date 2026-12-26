# MirageWhisper

静态大气光学观测辅助站，使用北京时间和中国城市与近海参考点预报。指数用于比较环境条件，未经实地观测校准，不能解释成现象发生概率。

## 使用

运行 `python3 -m http.server 8000`，访问 http://localhost:8000 。计算逻辑可用 `node optics.test.mjs` 验证。

- 海市蜃楼页聚焦上蜃景。点击日间连续逆温时次，或在热图中拖动、使用左右方向键查看各小时的温度曲线。热图以距地高度为纵轴，曲线按采样层等距排列。深色标记连续升温，黄线标记层顶。
- 绿闪页在日出、日落间切换。根据方位角提前确认地平线无遮挡。请勿直视太阳或通过未安装合规太阳滤镜的光学设备观日。
- 默认请求所选城市的 [Open-Meteo ECMWF IFS](https://open-meteo.com/en/docs/ecmwf-api) 七天预报，明确指定 ECMWF IFS 0.25°（`ecmwf_ifs025`），小时序列含接口插值。城市对比按需每批加载 10 城。有近海参考点的城市按 offshore.mjs 中的坐标请求海上 EC 剖面和 [Marine](https://open-meteo.com/en/docs/marine-weather-api) 邻近海温。近海点是区域参考，可能与实际观测位置相距数十公里。城市排行中的“海”标识代表近海剖面。无匹配参考点或近海预报不可用时显示陆地对照。
- 刷新清除当前页面的城市缓存。网络失败时可主动切换演示，模拟值不与预报混排。旧版 data/latest.json 不再作为输入。

## 指标与局限

**温度剖面**。使用 2 m 气温及 1000、925、850、700、600、500、400、300 hPa 的温度、位势高度。减去格点海拔后剔除地面以下的层。不把热图插值当作独立分层。要求升温至少 0.5°C、厚度至少 30 m。仅以升温段计算梯度，不计入层顶以上的降温。数值模式无法解析米级薄层，格点海拔与实际视点高度也可能不同。

**上蜃景条件指数**。取日出至日落之间的整点，仅比较层顶不超过 2000 m 的相邻温度层。至少有一对有效读数才算有效时次。有效覆盖不足 75% 不评分。信号为 min(升温 / 4°C, 1) × (1 − 层底 / 2000 m) × min(1, 300 m / 层间距)。2 m 气温减海温每增加 1°C，信号上调 5%，负温差反向修正，调整幅度限制在 ±20%，最后信号封顶为 1。海温缺测时不修正，未检出逆温时不单独计海温分。总分为最大信号 × 60 + 有逆温的有效时次占比 × 40。不判别下蜃景、光学波导或具体目标成像。

**晨昏逆温**。取最接近日出或日落的整点，在城市全部有效采样层（2 m 至距地 10000 m）中合并连续升温段，按最大升温幅度（°C）比较，不限制层底高度，不使用海温。0 表示未检出，缺测显示为横线。该值只描述逆温，不能判定绿闪必然出现。日出日落优先用 ECMWF IFS 接口返回的天文时刻。方位按 NOAA 年角近似公式和 90.833° 天顶距估算，不考虑实际地形及异常折射。

上述阈值、归一化尺度和权重均为项目经验参数，文献提供现象机制与太阳位置算法，并未验证本站评分。

## 依据

- WMO 国际云图集 [Mirage](https://cloudatlas.wmo.int/en/mirage.html) 与 [Green flash](https://cloudatlas.wmo.int/en/green-flash.html)
- Young, Kattawar & Parviainen (1997), [Sunset Science. I. The Mock Mirage](https://aty.sdsu.edu/reading.html#mock), Applied Optics 36, 2689–2700
- Andrew T. Young, [绿闪分类与观测条件](https://aty.sdsu.edu/papers/Zenit/glance.html)
- NOAA Global Monitoring Division, [General Solar Position Calculations](https://gml.noaa.gov/grad/solcalc/solareqns.PDF)

地图复用 WeatherWhisper 的中国视角世界边界、省界和十段线文件，以及相同的底图样式。边界数据由 Natural Earth 中国视角和阿里云 DataV 生成，地图组件为 MapLibre GL JS（许可证见 vendor/LICENSE.txt）。地图展示已加载城市的当前日期和模式，灰点表示数据未加载或缺测。

城市目录包含 WeatherWhisper 的 339 个中国地级行政单元、台湾地区 22 个市县与直辖市，以及大陆县级市。县级市名录来自 modood/Administrative-divisions-of-China，坐标来自阿里云 DataV；新星市和白杨市的坐标来自 Wikidata 与维基百科。海市蜃楼地图只列沿海行政区。当前已有 44 个经过接口核验的近海参考点，其他沿海城市若无可用近海数据，则不计算海市蜃楼指数。地图默认展开，输入城市或省份可筛选圆点，点击圆点选城。数据按所选城市加载，完整排行需主动请求。
