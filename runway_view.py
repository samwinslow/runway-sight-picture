"""
Runway-in-perspective generator (rectilinear / pinhole projection).

Eye on a 3.00 deg glidepath, 1,000 ft above the runway plane, on extended centerline,
looking along the glidepath at the aim point.
Outputs: runway_view.svg (pilot's-eye perspective), runway_plan.svg (top-down, orthographic)
and runway_glyphs.svg (QA sheet of every designator digit, top-down, to scale).

All angles in the image are exact: a feature at angle (az, el) from the line of sight
is drawn at (f*tan(az'), f*tan(el')) in the camera frame. When the image is viewed with
its width W at distance D = (W/2)/tan(HFOV/2), every angle in it matches the real world.
"""
import math

# ---------------- parameters ----------------
H_FT        = 100.0    # eye height above TDZE (ft); TDZE = highest runway point in the first 3,000 ft
GS_DEG      = 3.0       # glidepath angle (deg)
ALONG_FT    = 100.0 / math.tan(math.radians(3.0)) - 1000.0   # along-track distance: eye -> threshold,
                        # horizontal, along extended centerline (ft); = 908.11, i.e. 100 ft on a 3° glidepath
SOLVE_FOR   = "H_FT"    # which of H_FT / GS_DEG / ALONG_FT is derived from the other two
                        # (its value above is ignored): H_FT = (ALONG_FT + AIM_FT) * tan(GS_DEG)
CAM_PITCH_DEG = -2.0    # camera pitch re: true horizontal (parallel to ground plane), deg; negative = nose down;
                        # -GS_DEG = looking at aim point
CAM_YAW_DEG = 0.0       # camera yaw re: runway centerline (deg); positive = nose right; applied before pitch
LAT_OFFSET_FT = 0.0     # eye's horizontal offset from extended centerline (ft); positive = right of centerline
AIM_FT      = 1000.0    # aim point distance past threshold (ft); glidepath meets runway here
RWY_LEN     = 5000.0    # ft
RWY_WID     = 75.0      # ft
SLOPE_PCT   = 0.0       # runway longitudinal slope, ft per 100 ft; positive = rises away from the threshold
CL_WID      = 3.0       # centerline stripe width (ft) = 36 in
CL_LEN      = 120.0     # centerline stripe length (ft)
CL_GAP      = 80.0      # gap between centerline stripes (ft)
DES_TEXT    = "36"      # runway designator at the approach end (digits 0-9)
DES_TEXT_FAR = None     # designator at the far end, read from the opposite direction;
                        # None = reciprocal of DES_TEXT (±18, e.g. 36 -> 18, 09 -> 27), "" = none
DES_START   = 190.0     # threshold -> near edge of numbers (ft): 20 + 150 ft threshold bars + 20
DES_HT      = 60.0      # digit height, measured along the runway (ft)
DES_CHAR_W  = 20.0      # digit width, across the runway (ft)
DES_STROKE_X = 4.0      # width of vertical strokes, measured across the runway (ft)
DES_STROKE_Z = 10.0     # thickness of horizontal strokes, measured along the runway (ft);
                        # > DES_STROKE_X pre-compensates for foreshortening at shallow view angles
DES_SPACING = 10.0      # gap between digits (ft)
CL_DES_GAP  = 30.0      # gap between end of numbers and first centerline stripe (ft)
HFOV_DEG    = 60.0      # horizontal field of view of the image (deg)
W, Hpx      = 1600, 900 # image size (px)
PLAN_SCALE  = 0.2       # top-down view scale (px per ft)
PLAN_MARGIN = 60        # top-down view margin around the runway (px)
GLYPH_SCALE = 6.0       # glyph QA sheet scale (px per ft)
EARTH_R_FT  = 20_902_231.0
# --------------------------------------------

# ---- runway surface: elevation re: threshold = s * (ft past threshold); TDZE = max over 1st 3,000 ft ----
slope = SLOPE_PCT / 100
TDZE = max(0.0, slope * min(3000.0, RWY_LEN))
k_aim = slope * AIM_FT - TDZE          # aim point elevation re: TDZE (glidepath passes through it)

# ---- resolve eye height / glidepath / along-track distance (exactly one is derived) ----
# H_FT = (ALONG_FT + AIM_FT) * tan(GS_DEG) + k_aim
if SOLVE_FOR == "ALONG_FT":
    if H_FT - k_aim <= 0:
        raise ValueError("eye is not above the aim point")
    d_aim = (H_FT - k_aim) / math.tan(math.radians(GS_DEG))   # horizontal distance to aim point
    ALONG_FT = d_aim - AIM_FT
elif SOLVE_FOR in ("H_FT", "GS_DEG"):
    d_aim = ALONG_FT + AIM_FT
    if d_aim <= 0:
        raise ValueError("ALONG_FT puts the eye at or past the aim point")
    if SOLVE_FOR == "H_FT":
        H_FT = d_aim * math.tan(math.radians(GS_DEG)) + k_aim
    else:
        if H_FT - k_aim <= 0:
            raise ValueError("eye is not above the aim point")
        GS_DEG = math.degrees(math.atan2(H_FT - k_aim, d_aim))
else:
    raise ValueError(f"SOLVE_FOR must be H_FT, GS_DEG or ALONG_FT, not {SOLVE_FOR!r}")

pitch = math.radians(-CAM_PITCH_DEG)  # depression of line of sight below true horizontal (positive = down)
yaw = math.radians(CAM_YAW_DEG)
f = (W / 2) / math.tan(math.radians(HFOV_DEG) / 2)  # focal length in px
cx, cy = W / 2, Hpx / 2

d_thr = d_aim - AIM_FT               # to threshold (= ALONG_FT)
d_end = d_thr + RWY_LEN              # to departure end

# camera basis (world: x right, y up, z forward along centerline)
# yaw about world vertical, then pitch about the camera's right axis; no roll, so the
# camera's right axis stays horizontal and true horizontal stays a level line in the image
hdg = (math.sin(yaw), 0.0, math.cos(yaw))          # horizontal heading of the line of sight
rgt = (math.cos(yaw), 0.0, -math.sin(yaw))
fwd = (hdg[0] * math.cos(pitch), -math.sin(pitch), hdg[2] * math.cos(pitch))
up  = (hdg[0] * math.sin(pitch),  math.cos(pitch), hdg[2] * math.sin(pitch))
elev = lambda z: slope * (z - d_thr)  # runway surface elevation at z (threshold = 0)
eye = (LAT_OFFSET_FT, TDZE + H_FT, 0.0)
dot = lambda a, b: sum(i * j for i, j in zip(a, b))

def cam(p):
    v = tuple(pi - ei for pi, ei in zip(p, eye))
    return dot(v, rgt), dot(v, up), dot(v, fwd)

def proj(p, ff=f, ox=cx, oy=cy, centre=(0.0, 0.0)):
    x, y, z = cam(p)
    return ox + ff * x / z - centre[0] * ff / f, oy - ff * y / z + centre[1] * ff / f

def ang(p):  # (azimuth, elevation) in deg relative to line of sight
    x, y, z = cam(p)
    return math.degrees(math.atan2(x, z)), math.degrees(math.atan2(y, z))

hw = RWY_WID / 2
corners = [(-hw, elev(d_thr), d_thr), (hw, elev(d_thr), d_thr), (hw, elev(d_end), d_end), (-hw, elev(d_end), d_end)]
aim = (0, elev(d_aim), d_aim)

# horizon: geometric (eye level) and visible (with dip, no refraction)
dip = math.degrees(math.sqrt(2 * H_FT / EARTH_R_FT))
y_eye_level = cy - f * math.tan(pitch)
y_vis_hor   = cy - f * math.tan(pitch - math.radians(dip))

# ---- numbers for the caption ----
a_thr = ang((0, 0, d_thr)); a_end = ang((0, 0, d_end))
def subtended(p, q):  # exact angle (deg) between eye->p and eye->q
    u = [a - e for a, e in zip(p, eye)]; v = [b - e for b, e in zip(q, eye)]
    return math.degrees(math.acos(max(-1.0, min(1.0, dot(u, v) / (math.hypot(*u) * math.hypot(*v))))))
def depression(p):    # exact angle (deg) of p below true horizontal from the eye
    return math.degrees(math.atan2(eye[1] - p[1], math.hypot(p[0] - eye[0], p[2] - eye[2])))
w_thr = subtended(corners[0], corners[1])
w_end = subtended(corners[3], corners[2])
dep_thr = depression((0, elev(d_thr), d_thr))
dep_end = depression((0, elev(d_end), d_end))
view_D_over_W = 1 / (2 * math.tan(math.radians(HFOV_DEG) / 2))

out = []
A = out.append
A(f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {W} {Hpx}" width="{W}" height="{Hpx}" '
  f'font-family="Helvetica, Arial, sans-serif">')
# sky / ground split at the visible horizon
A(f'<rect width="{W}" height="{Hpx}" fill="#cfe3f3"/>')
A(f'<rect y="{y_vis_hor:.2f}" width="{W}" height="{Hpx - y_vis_hor:.2f}" fill="#b9c79a"/>')
A(f'<line x1="0" x2="{W}" y1="{y_eye_level:.2f}" y2="{y_eye_level:.2f}" stroke="#355" '
  f'stroke-dasharray="6 5" stroke-width="1"/>')
A(f'<text x="{W-12}" y="{y_eye_level-6:.1f}" text-anchor="end" font-size="13" fill="#355">'
  f'eye level (0°)</text>')
A(f'<text x="{W-12}" y="{y_vis_hor+17:.1f}" text-anchor="end" font-size="13" fill="#354">'
  f'visible horizon (dip {dip:.2f}°)</text>')

# angular scales (exact gnomonic: offset = f*tan(theta))
for e in range(-25, 25):          # elevation relative to the camera's line of sight (0 = image centre)
    y = cy - f * math.tan(math.radians(e))
    if 10 <= y <= Hpx - 100:
        L = 16 if e % 5 == 0 else 8
        A(f'<line x1="0" x2="{L}" y1="{y:.2f}" y2="{y:.2f}" stroke="#222" stroke-width="1"/>')
        if e % 5 == 0:
            A(f'<text x="20" y="{y+4:.1f}" font-size="12" fill="#222">{abs(e)}°</text>')
# eye-level horizon crosses this scale at the camera pitch angle
A(f'<line x1="0" x2="16" y1="{y_eye_level:.2f}" y2="{y_eye_level:.2f}" stroke="#355" stroke-width="2"/>')
A(f'<text x="58" y="{y_eye_level-6:.1f}" font-size="12" font-weight="bold" fill="#355">'
  f'{CAM_PITCH_DEG:+.1f}° (camera pitch)</text>')
for k in range(-30, 31):
    x = cx + f * math.tan(math.radians(k))
    L = 16 if k % 10 == 0 else 8
    A(f'<line x1="{x:.2f}" x2="{x:.2f}" y1="{Hpx}" y2="{Hpx-L}" stroke="#222" stroke-width="1"/>')
    if k % 10 == 0 and abs(k) < 30:
        A(f'<text x="{x:.1f}" y="{Hpx-22}" font-size="12" text-anchor="middle" fill="#222">{k}°</text>')
A('<text x="20" y="22" font-size="11" fill="#222">pitch</text>')
A(f'<text x="{cx}" y="{Hpx-38}" font-size="11" text-anchor="middle" fill="#222">azimuth</text>')

def runway(projector):
    pts = [projector(c) for c in corners]
    s = " ".join(f"{x:.3f},{y:.3f}" for x, y in pts)
    g_ = [f'<polygon points="{s}" fill="#4a4a4a"/>']
    # centerline: each stripe is a flat CL_WID x CL_LEN rectangle on the runway plane,
    # projected corner by corner. Pattern is centred along the runway length.
    for z0, z1 in cl_stripes:
        e0, e1 = elev(z0), elev(z1)
        q = [projector((-cw, e0, z0)), projector((cw, e0, z0)),
             projector((cw, e1, z1)), projector((-cw, e1, z1))]
        g_.append('<polygon points="' + " ".join(f"{x:.3f},{y:.3f}" for x, y in q) + '" fill="#fff"/>')
    # designator: ground-plane outline polygons, every vertex projected. One path with
    # nonzero fill; all subpaths share orientation, so overlaps render as an exact union.
    d = []
    for poly in des_polys:
        pts = [projector((x, elev(z), z)) for x, z in poly]
        d.append("M" + " L".join(f"{x:.3f},{y:.3f}" for x, y in pts) + "Z")
    g_.append(f'<path d="{" ".join(d)}" fill="#fff" fill-rule="nonzero"/>')
    return "\n".join(g_)

# ---- built-in stroke typeface (block style: straight strokes, square corners) ----
# Skeletons in a unit box (u right, v up = away from the viewer). Each glyph is a list of
# strokes; each stroke is a polyline. No chamfers: the rectangular pen gives square inner and
# outer corners. 6/9 use a straight, slightly sloping ascender/descender instead of a curve.
def _rect(v0, v1):  # closed rectangle spanning v0..v1, full width
    return [(0, v0), (1, v0), (1, v1), (0, v1), (0, v0)]

BOWL = 0.55        # height of the 5/6/9 bowl (box units)
ASC_LEAN = 0.6     # horizontal lean of the 6/9 ascender over its height (box units)
HOOK = 0.10        # length of the 2/3/5 end hooks (box units, skeleton)

GLYPHS = {
    "0": [_rect(0, 1)],
    "1": [[(0.3, 0.88), (0.6, 1), (0.6, 0)]],
    "2": [[(0, 1 - HOOK), (0, 1), (1, 1), (1, 0.6), (0, 0.15), (0, 0), (1, 0)]],
    "3": [[(0, 1 - HOOK), (0, 1), (1, 1), (1, 0), (0, 0), (0, HOOK)], [(0.3, 0.5), (1, 0.5)]],
    "4": [[(0.75, 0), (0.75, 1), (0, 0.32), (1, 0.32)]],
    "5": [[(1, 1), (0, 1), (0, BOWL), (1, BOWL), (1, 0), (0, 0), (0, HOOK)]],
    "6": [_rect(0, BOWL), [(0, BOWL), (ASC_LEAN, 1)]],
    "7": [[(0, 1), (1, 1), (0.35, 0)]],
    "8": [_rect(0, 1), [(0, 0.5), (1, 0.5)]],
}
GLYPHS["9"] = [[(1 - u, 1 - v) for u, v in s] for s in GLYPHS["6"]]

def _hull(pts):  # convex hull, CCW (monotone chain)
    pts = sorted(set(pts))
    cross = lambda o, a, b: (a[0]-o[0])*(b[1]-o[1]) - (a[1]-o[1])*(b[0]-o[0])
    lo, hi = [], []
    for p in pts:
        while len(lo) >= 2 and cross(lo[-2], lo[-1], p) <= 0: lo.pop()
        lo.append(p)
    for p in reversed(pts):
        while len(hi) >= 2 and cross(hi[-2], hi[-1], p) <= 0: hi.pop()
        hi.append(p)
    return lo[:-1] + hi[:-1]

def glyph_outlines(ch, w, h, stroke_x, stroke_z):
    """Filled outline polygons for one glyph in ground feet, box w x h, origin bottom-left.
    The skeleton is swept with a rectangular pen (stroke_x across, stroke_z along the runway):
    vertical strokes are stroke_x wide, horizontal strokes stroke_z thick, ends and corners
    square. Each segment's sweep is the convex hull of the pen at both ends (exact Minkowski
    sum); all polygons are CCW so their nonzero-fill union is exact."""
    if ch not in GLYPHS:
        raise ValueError(f"designator character {ch!r} not in built-in typeface (0-9 only)")
    ex, ez = stroke_x / 2, stroke_z / 2
    sk = lambda p: (ex + p[0] * (w - 2 * ex), ez + p[1] * (h - 2 * ez))
    pen = [(-ex, -ez), (ex, -ez), (ex, ez), (-ex, ez)]
    polys = []
    for stroke in GLYPHS[ch]:
        pts = [sk(p) for p in stroke]
        for a, b in zip(pts, pts[1:]):
            polys.append(_hull([(c[0] + dx, c[1] + dz) for c in (a, b) for dx, dz in pen]))
    return polys

def reciprocal(t):
    """Opposite-end designator: heading/10 +/- 18, wrapped to 1..36. Keeps a leading zero."""
    if not t.isdigit() or not 1 <= int(t) <= 36:
        return None
    r = (int(t) + 17) % 36 + 1
    return f"{r:02d}" if t.startswith("0") else str(r)

if DES_TEXT_FAR is None:
    DES_TEXT_FAR = reciprocal(DES_TEXT) or ""

# Glyphs laid out on the ground: x across the runway, z along it; glyph "up" points away
# from the viewer. Each glyph fills a DES_CHAR_W x DES_HT ft box. The far-end designator is
# the same layout rotated 180 deg about the runway's midpoint, so it reads from the far end.
def des_layout(text):  # polygons in (x, ft past the threshold the text faces)
    total_w = len(text) * DES_CHAR_W + (len(text) - 1) * DES_SPACING
    out = []
    for i, ch in enumerate(text):
        x0 = -total_w / 2 + i * (DES_CHAR_W + DES_SPACING)
        for poly in glyph_outlines(ch, DES_CHAR_W, DES_HT, DES_STROKE_X, DES_STROKE_Z):
            out.append([(x0 + u, v) for u, v in poly])
    return out

des_total_w = len(DES_TEXT) * DES_CHAR_W + (len(DES_TEXT) - 1) * DES_SPACING
des_polys = [[(x, d_thr + DES_START + v) for x, v in poly] for poly in des_layout(DES_TEXT)]
des_polys += [[(-x, d_end - DES_START - v) for x, v in poly] for poly in des_layout(DES_TEXT_FAR)]

# centerline stripe positions (distance from eye, ft): between the designator zones at each
# end (DES_START + DES_HT + CL_DES_GAP from each threshold), pattern centred in that span.
cw = CL_WID / 2
cl_zone = DES_START + DES_HT + CL_DES_GAP
cl_span = RWY_LEN - 2 * cl_zone
n_cl = int((cl_span + CL_GAP) // (CL_LEN + CL_GAP))
cl_first = d_thr + cl_zone + (cl_span - (n_cl * CL_LEN + (n_cl - 1) * CL_GAP)) / 2
cl_stripes = [(cl_first + i * (CL_LEN + CL_GAP), cl_first + i * (CL_LEN + CL_GAP) + CL_LEN)
              for i in range(n_cl)]

# true-scale runway in the main view
A(runway(proj))

# caption
lat_txt = ("on centerline" if LAT_OFFSET_FT == 0 else
           f"{abs(LAT_OFFSET_FT):,.0f}′ {'right' if LAT_OFFSET_FT > 0 else 'left'} of centerline")
cap = [
    f"{RWY_LEN:,.0f}′ × {RWY_WID:.0f}′ runway{f' (slope {SLOPE_PCT:+.1f}%)' if SLOPE_PCT else ''} · eye {H_FT:,.0f}′ above {'TDZE' if SLOPE_PCT else 'runway'}, {lat_txt}, on a {GS_DEG:.1f}° glidepath "
    f"({d_aim/6076.12:.2f} NM from aim point, aim point {AIM_FT:,.0f}′ past threshold) · camera pitch {CAM_PITCH_DEG:+.1f}°, yaw {CAM_YAW_DEG:+.1f}° re: horizontal / centerline",
    f"Threshold: {dep_thr:.2f}° below horizon, {w_thr:.3f}° wide · far end: {dep_end:.2f}° below, {w_end:.3f}° wide · "
    f"runway spans {dep_thr-dep_end:.2f}° vertically",
    f"Rectilinear projection, {HFOV_DEG:.0f}° horizontal FOV. View at {view_D_over_W:.3f}× image width "
    f"(e.g. 1 m wide → {view_D_over_W:.2f} m away) for true angular size.",
]
for i, t in enumerate(cap):
    A(f'<text x="60" y="{Hpx-110+i*18}" font-size="13" fill="#111">{t}</text>')
A('</svg>')

open("runway_view.svg", "w").write("\n".join(out))
for t in cap: print(t)
print("runway px height:", proj(corners[0])[1]-proj(corners[2])[1], "thr width px:", proj(corners[1])[0]-proj(corners[0])[0])

# ================= top-down view (orthographic, directly overhead) =================
# Same world geometry (corners, cl_stripes, des_polys) drawn with a plan projector:
# drop y, scale x and z uniformly. Threshold at the bottom, approach from below.
s_p = PLAN_SCALE
PW = 2 * PLAN_MARGIN + RWY_WID * s_p + 200          # extra room on the right for labels
PH = 2 * PLAN_MARGIN + RWY_LEN * s_p + 40           # extra room at the bottom for the caption
p_cx = PLAN_MARGIN + RWY_WID * s_p / 2
p_thr_y = PLAN_MARGIN + RWY_LEN * s_p

def plan(p):
    return p_cx + p[0] * s_p, p_thr_y - (p[2] - d_thr) * s_p

out = []
A = out.append
A(f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {PW:.2f} {PH:.2f}" width="{PW:.2f}" '
  f'height="{PH:.2f}" font-family="Helvetica, Arial, sans-serif">')
A(f'<rect width="{PW:.2f}" height="{PH:.2f}" fill="#b9c79a"/>')
A(runway(plan))

# labels at exact along-runway positions (ft past threshold)
lx = p_cx + hw * s_p + 12
for label, z in [("threshold", d_thr), (f"aim point ({AIM_FT:,.0f}′)", d_aim), ("far end", d_end)]:
    y = plan((0, 0, z))[1]
    A(f'<line x1="{lx-8:.2f}" x2="{lx-2:.2f}" y1="{y:.2f}" y2="{y:.2f}" stroke="#222" stroke-width="1"/>')
    A(f'<text x="{lx+2:.2f}" y="{y+4:.2f}" font-size="12" fill="#222">{label}</text>')

# scale bar: 1,000 ft, end ticks only
sb_x, sb_y = lx + 110, PLAN_MARGIN
A(f'<line x1="{sb_x:.2f}" x2="{sb_x:.2f}" y1="{sb_y:.2f}" y2="{sb_y + 1000*s_p:.2f}" stroke="#222" stroke-width="1.5"/>')
for k in (0, 1000):
    y = sb_y + k * s_p
    A(f'<line x1="{sb_x-4:.2f}" x2="{sb_x+4:.2f}" y1="{y:.2f}" y2="{y:.2f}" stroke="#222" stroke-width="1"/>')
A(f'<text x="{sb_x+8:.2f}" y="{sb_y + 500*s_p + 4:.2f}" font-size="12" fill="#222">1,000′</text>')

pcap = f"Top-down, orthographic · {RWY_LEN:,.0f}′ × {RWY_WID:.0f}′ · 1 px = {1/s_p:.1f} ft"
A(f'<text x="{PLAN_MARGIN/2:.2f}" y="{PH - 20:.2f}" font-size="12" fill="#111">{pcap}</text>')
A('</svg>')
open("runway_plan.svg", "w").write("\n".join(out))
print(pcap)
print("plan px: runway", plan(corners[1])[0]-plan(corners[0])[0], "x", plan(corners[0])[1]-plan(corners[2])[1])

# ================= glyph QA sheet (all digits, top-down, to scale) =================
# Exactly the outlines glyph_outlines() feeds into both views, drawn flat in ground feet.
# Dashed box = the DES_CHAR_W x DES_HT cell; "up" on the sheet = away from the threshold.
gs = GLYPH_SCALE
digits = "0123456789"
cell = DES_CHAR_W + DES_SPACING
GW = (len(digits) * cell + DES_SPACING) * gs
GH = (DES_HT + 30) * gs
g_base = (10 + DES_HT) * gs                      # sheet y of the glyph baseline (z = 0)
out = []
A = out.append
A(f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {GW:.2f} {GH:.2f}" width="{GW:.2f}" '
  f'height="{GH:.2f}" font-family="Helvetica, Arial, sans-serif">')
A(f'<rect width="{GW:.2f}" height="{GH:.2f}" fill="#4a4a4a"/>')
for i, ch in enumerate(digits):
    gx = (DES_SPACING + i * cell) * gs
    A(f'<rect x="{gx:.2f}" y="{g_base - DES_HT*gs:.2f}" width="{DES_CHAR_W*gs:.2f}" height="{DES_HT*gs:.2f}" '
      f'fill="none" stroke="#9ab" stroke-width="1" stroke-dasharray="4 3"/>')
    d = " ".join("M" + " L".join(f"{gx + x*gs:.3f},{g_base - z*gs:.3f}" for x, z in poly) + "Z"
                 for poly in glyph_outlines(ch, DES_CHAR_W, DES_HT, DES_STROKE_X, DES_STROKE_Z))
    A(f'<path d="{d}" fill="#fff" fill-rule="nonzero"/>')
    A(f'<text x="{gx + DES_CHAR_W*gs/2:.2f}" y="{g_base + 6*gs:.2f}" font-size="14" text-anchor="middle" '
      f'fill="#ddd">{ch}</text>')
gcap = (f"Designator glyphs, top-down · cell {DES_CHAR_W:g}′ × {DES_HT:g}′ · strokes {DES_STROKE_X:g}′ across, "
        f"{DES_STROKE_Z:g}′ along · 1 px = {1/gs:.3g} ft")
A(f'<text x="{DES_SPACING*gs:.2f}" y="{GH - 2*gs:.2f}" font-size="13" fill="#ddd">{gcap}</text>')
A('</svg>')
open("runway_glyphs.svg", "w").write("\n".join(out))
print(gcap)

