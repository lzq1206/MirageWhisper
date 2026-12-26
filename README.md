# MirageWhisper

静态大气光学观测辅助站，使用北京时间和中国城市单格点预报。指数用于比较环境条件，未经实地观测校准，不能解释成现象发生概率。

## 使用

运行 `python3 -m http.server 8000`，访问 http://localhost:8000 。计算逻辑可用 `node optics.test.mjs` 验证。

- 海市蜃楼页聚焦上蜃景。点击日间连续逆温时次，或在热图中拖动、使用左右方向键查看各小时的温度曲线。热图以距地高度为纵轴，曲线按采样层等距排列。深色标记连续升温，黄线标记层顶。
- 绿闪页在日出、日落间切换。根据方位角提前确认地平线无遮挡；格点云量和能见度不能反映整条视线。请勿直视太阳或通过未安装合规太阳滤镜的光学设备观日。
- 默认请求所选城市的 [Open-Meteo GFS](https://open-meteo.com/en/docs/gfs-api) 七天预报。城市对比按需每批加载 10 城。沿海城市单独查看时尝试读取 [Marine](https://open-meteo.com/en/docs/marine-weather-api) 邻近海温。海气温差带符号展示，不参与评分。
- 刷新清除当前页面的城市缓存。网络失败时可主动切换演示，模拟值不与预报混排。旧版 data/latest.json 不再作为输入。

## 指标与局限

**低空逆温**。使用 2 m 气温及 1000、975、950、925、900、850、800、700、600、500 hPa 的温度、位势高度。减去格点海拔后剔除地面以下的层。合并连续升温段，缺测温度切断连续段。要求升温至少 0.5°C、厚度至少 30 m。仅以升温段计算梯度，不计入层顶以上的降温。数值模式无法解析米级薄层，格点海拔与实际视点高度也可能不同。

**上蜃景条件指数**。取日出至日落之间的整点，距地 1500 m 内至少有两个有效样本才算有效时次。有效覆盖不足 75% 不评分。层底不超过 500 m 时，信号为 min(升温 / 4°C, 1) × (1 − 层底 / 1000 m)。总分为最大信号 × 60 + 有逆温的有效时次占比 × 40。不判别下蜃景、光学波导或具体目标成像。

**绿闪通透指数**。取最接近日出或日落的整点，100 × (1 − 低云比例) × (1 − 0.25 × 总云比例) × min(水平能见度 / 20 km, 1)，任一输入缺失则不评分。绿闪可伴随下蜃景或模拟蜃景，因此不要求检出逆温。日出日落优先用 GFS 接口返回的天文时刻。方位按 NOAA 年角近似公式和 90.833° 天顶距估算，不考虑实际地形及异常折射。

上述阈值、归一化尺度和权重均为项目经验参数，文献提供现象机制与太阳位置算法，并未验证本站评分。

## 依据

- WMO 国际云图集 [Mirage](https://cloudatlas.wmo.int/en/mirage.html) 与 [Green flash](https://cloudatlas.wmo.int/en/green-flash.html)
- Young, Kattawar & Parviainen (1997), [Sunset Science. I. The Mock Mirage](https://aty.sdsu.edu/reading.html#mock), Applied Optics 36, 2689–2700
- Andrew T. Young, [绿闪分类与观测条件](https://aty.sdsu.edu/papers/Zenit/glance.html)
- NOAA Global Monitoring Division, [General Solar Position Calculations](https://gml.noaa.gov/grad/solcalc/solareqns.PDF)
