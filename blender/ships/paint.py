"""Hull numbers and weathered paint for the custom ship. All our own work: the lettering is a stroke
font written here and the paint texture is generated from noise. No third-party art and no photos.

The number is geometry lying on the hull plating (it survives every export); the paint is an image
on each painted material with box-projected UVs, packed into the GLB.
"""

# Strokes on a 4 wide x 6 high grid: "x y x y ...", polylines separated by "|".
_FONT = {
    "0": "0 0 4 0 4 6 0 6 0 0", "1": "1 5 2 6 2 0", "2": "0 6 4 6 4 3 0 3 0 0 4 0",
    "3": "0 6 4 6 4 0 0 0|1 3 4 3", "4": "0 6 0 3 4 3|4 6 4 0", "5": "4 6 0 6 0 3 4 3 4 0 0 0",
    "6": "4 6 0 6 0 0 4 0 4 3 0 3", "7": "0 6 4 6 2 0", "8": "0 0 4 0 4 6 0 6 0 0|0 3 4 3",
    "9": "4 3 0 3 0 6 4 6 4 0 0 0", "A": "0 0 0 4 2 6 4 4 4 0|0 2 4 2",
    "B": "0 0 0 6 3 6 4 5 3 3 4 1 3 0 0 0|0 3 3 3", "C": "4 6 0 6 0 0 4 0",
    "D": "0 0 0 6 2 6 4 4 4 2 2 0 0 0", "E": "4 6 0 6 0 0 4 0|0 3 3 3", "F": "4 6 0 6 0 0|0 3 3 3",
    "G": "4 6 0 6 0 0 4 0 4 3 2 3", "H": "0 0 0 6|4 0 4 6|0 3 4 3", "I": "2 0 2 6|1 6 3 6|1 0 3 0",
    "J": "4 6 4 0 0 0 0 2", "K": "0 0 0 6|4 6 0 3 4 0", "L": "0 6 0 0 4 0", "M": "0 0 0 6 2 3 4 6 4 0",
    "N": "0 0 0 6 4 0 4 6", "O": "0 0 4 0 4 6 0 6 0 0", "P": "0 0 0 6 4 6 4 3 0 3",
    "Q": "0 0 4 0 4 6 0 6 0 0|2 2 4 0", "R": "0 0 0 6 4 6 4 3 0 3|1 3 4 0",
    "S": "4 6 0 6 0 3 4 3 4 0 0 0", "T": "0 6 4 6|2 6 2 0", "U": "0 6 0 0 4 0 4 6",
    "V": "0 6 2 0 4 6", "W": "0 6 1 0 2 3 3 0 4 6", "X": "0 0 4 6|0 6 4 0", "Y": "0 6 2 3 4 6|2 3 2 0",
    "Z": "0 6 4 6 0 0 4 0", "-": "1 3 3 3",
}
CHARS = "".join(_FONT) + " "
MAX_CHARS = 8
STROKE = 0.17      # stroke width as a fraction of the letter height
TILE_M = 8.0       # one paint texture covers this many metres
PIXELS = 512


def layout(text, height):
    """The centre lines of the strokes of ``text``, as ([((u, v), (u, v)), ...], width): metres,
    centred on (0, 0), ``height`` tall including the stroke's own width, u to the reader's right."""
    w = STROKE * height
    unit = (height - w) / 6.0
    advance = 4 * unit + w + 0.2 * height
    segs, x = [], 0.0
    for ch in text:
        for line in _FONT.get(ch, "").split("|"):
            n = [float(v) for v in line.split()]
            pts = [(x + n[i] * unit, n[i + 1] * unit) for i in range(0, len(n), 2)]
            segs.extend(zip(pts, pts[1:]))
        x += advance
    if not segs:
        return [], 0.0
    us = [u for s in segs for u, _ in s]
    mid = (min(us) + max(us)) / 2
    half = (height - w) / 2
    out = [tuple((u - mid, v - half) for u, v in s) for s in segs]
    # ends are extended by half a stroke when drawn, so the drawn extent is w wider than the lines
    out = [_extend(s, w / 2) for s in out]
    return out, max(us) - min(us) + w


def _extend(seg, by):
    (u0, v0), (u1, v1) = seg
    du, dv = u1 - u0, v1 - v0
    n = (du * du + dv * dv) ** 0.5
    du, dv = du / n * by, dv / n * by
    return (u0 - du, v0 - dv), (u1 + du, v1 + dv)


def side_x(x0, u, sgn):
    """Hull x for a letter offset u (reader's right): on the port side (sgn +1) the bow is on the
    reader's left, on starboard on the right."""
    return x0 - sgn * u


def hull_number(me3d, form, text, x0, z0, height, color, parent):
    """Paint ``text`` on both sides of the hull, centred at (x0, z0), as part Hull__Number."""
    from mathutils import Vector
    from mathutils.bvhtree import BVHTree
    # lie on the plating as built: its flat facets stand proud of the calculated curve in places
    at = _world_offset(parent)
    plating = BVHTree.FromPolygons([v.co + at for v in parent.data.vertices],
                                   [tuple(f.vertices) for f in parent.data.polygons])
    mb = me3d.MeshBuilder()
    mat = me3d.material(color, "hull_number")
    half = STROKE * height / 2
    segs, _ = layout(text, height)
    for sgn in (1, -1):
        def on_hull(u, v):
            x, z = side_x(x0, u, sgn), z0 + v
            hit = plating.ray_cast(Vector((x, sgn * 200.0, z)), Vector((0, -sgn, 0)))[0]
            y = abs(hit.y) if hit else form.half_breadth_at(x, z)
            return Vector((x, sgn * (y + 0.05), z))
        for (u0, v0), (u1, v1) in segs:
            du, dv = u1 - u0, v1 - v0
            n = (du * du + dv * dv) ** 0.5
            pu, pv = -dv / n * half, du / n * half
            along = max(1, int(n / 0.2) + 1)       # small pieces, so they follow the curve
            across = max(1, int(2 * half / 0.2) + 1)
            def at_(a, c):
                k = 2 * c - 1
                return on_hull(u0 + du * a + pu * k, v0 + dv * a + pv * k)
            for i in range(along):
                for j in range(across):
                    a, b = i / along, (i + 1) / along
                    c, d = j / across, (j + 1) / across
                    quad = [at_(a, c), at_(b, c), at_(b, d), at_(a, d)]
                    if (quad[1] - quad[0]).cross(quad[3] - quad[0]).y * sgn < 0:
                        quad.reverse()
                    mb.add(quad, [(0, 1, 2, 3)], mat)
    return mb.to_object("Hull__Number", pivot=(0, 0, 0), parent=parent,
                        recalc_normals=False)   # loose strokes: recalculating flips some inward


def _noise(np, rng, cells_x, cells_y):
    """Smooth noise 0..1 on a PIXELS square that tiles without a seam."""
    grid = rng.random((cells_y, cells_x))

    def axis(cells):
        t = np.arange(PIXELS) * cells / PIXELS
        i = t.astype(int)
        f = t - i
        return i % cells, (i + 1) % cells, f * f * (3 - 2 * f)
    x0, x1, fx = axis(cells_x)
    y0, y1, fy = axis(cells_y)
    top = grid[np.ix_(y0, x0)] * (1 - fx) + grid[np.ix_(y0, x1)] * fx
    low = grid[np.ix_(y1, x0)] * (1 - fx) + grid[np.ix_(y1, x1)] * fx
    return top * (1 - fy[:, None]) + low * fy[:, None]


def _paint_image(name, linear_rgb, amount, streaks, seed):
    import bpy
    import numpy as np
    rng = np.random.default_rng(seed)
    base = np.array(linear_rgb, dtype=float)
    base = np.where(base <= 0.0031308, base * 12.92, 1.055 * np.maximum(base, 0) ** (1 / 2.4) - 0.055)
    mottle = _noise(np, rng, 6, 6) * 0.6 + _noise(np, rng, 24, 24) * 0.3 + _noise(np, rng, 96, 96) * 0.1
    shade = 1.0 + amount * 0.28 * (mottle - 0.5)
    # plate seams every 2 m up and every 4 m along
    seam = np.zeros((PIXELS, PIXELS))
    seam[::PIXELS // 4, :] = 1
    seam[:, ::PIXELS // 2] = 1
    shade -= amount * 0.07 * seam
    rgb = base[None, None, :] * shade[:, :, None]
    if streaks:   # narrow and long down the plating, with a hint of rust
        run = np.clip(_noise(np, rng, 80, 3) * _noise(np, rng, 24, 6) * 2.2 - 0.75, 0, 1)
        rust = np.array((0.36, 0.22, 0.13))
        k = (amount * 0.5 * run)[:, :, None]
        rgb = rgb * (1 - k) + rust * k
    rgba = np.ones((PIXELS, PIXELS, 4), dtype=np.float32)
    rgba[:, :, :3] = np.clip(rgb, 0, 1)
    img = bpy.data.images.new(name, PIXELS, PIXELS, alpha=True)
    img.pixels.foreach_set(rgba.ravel())
    img.pack()
    return img


def weather(objects, amount):
    """Give every painted material on ``objects`` a paint-and-wear texture (glass excepted) and
    box-projected UVs. ``objects`` is [(object, streaks)]."""
    import bpy
    done = {}
    seed = 0
    for ob, streaks in objects:
        mesh = ob.data
        for mat in mesh.materials:
            if mat is None or mat.name in done or mat.name.startswith("glass"):
                continue
            seed += 1
            bsdf = next(n for n in mat.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
            colour = tuple(bsdf.inputs["Base Color"].default_value)[:3]
            tex = mat.node_tree.nodes.new("ShaderNodeTexImage")
            tex.image = _paint_image(f"paint_{mat.name}", colour, amount, streaks, seed)
            mat.node_tree.links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])
            done[mat.name] = True
    # every mesh wearing a painted material needs UVs (the rudder shares the hull's paint)
    for ob in bpy.data.objects:
        if ob.type == "MESH" and any(m and m.name in done for m in ob.data.materials):
            _box_uvs(ob)


def _box_uvs(ob):
    mesh = ob.data
    uv = (mesh.uv_layers.active or mesh.uv_layers.new(name="UVMap")).data
    at = _world_offset(ob)
    for poly in mesh.polygons:
        n = poly.normal
        ax, ay, az = abs(n.x), abs(n.y), abs(n.z)
        for li in poly.loop_indices:
            v = mesh.vertices[mesh.loops[li].vertex_index].co + at
            if az >= ax and az >= ay:
                uv[li].uv = (v.x / TILE_M, v.y / TILE_M)
            elif ay >= ax:
                uv[li].uv = (v.x / TILE_M, v.z / TILE_M)
            else:
                uv[li].uv = (v.y / TILE_M, v.z / TILE_M)


def _world_offset(ob):
    """Builder objects are unrotated, so world position is the sum of locations up the chain."""
    from mathutils import Vector
    at = Vector((0, 0, 0))
    while ob is not None:
        at += ob.location
        ob = ob.parent
    return at
