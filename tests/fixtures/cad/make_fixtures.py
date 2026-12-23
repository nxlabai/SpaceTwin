"""Writes the synthetic drawings of this folder and the coordinates that ezdxf computes for them.

The drawings are invented; none of their content comes from a real plan. Run after changing this file:
    pip install ezdxf==1.4.5 && python tests/fixtures/cad/make_fixtures.py
"""
import json
import math
from pathlib import Path

import ezdxf
from ezdxf.math import Matrix44, Vec3, bulge_to_arc

HERE = Path(__file__).parent
DOWN = {'extrusion': (0, 0, -1)}


def build(version, encoding):
    doc = ezdxf.new(version, units=4, setup=['dimstyles'])
    doc.encoding = encoding
    for name, attribs in {
        '벽체': {}, 'XREF$0$A-DOOR': {}, 'FROZEN': {}, 'OFF': {}, 'FURN': {}, 'TEXT': {},
    }.items():
        doc.layers.add(name, **attribs)
    doc.layers.get('FROZEN').freeze()
    doc.layers.get('OFF').off()

    # Every entity type, in a block whose base point is not the origin.
    b = doc.blocks.new('SHAPES', base_point=(100, 50))
    b.add_line((0, 0), (400, 0), dxfattribs={'layer': '0'})
    b.add_line((0, 0, 30), (0, 300, 30), dxfattribs={'layer': '벽체'})
    b.add_arc((200, 100), 90, 20, 110, dxfattribs={'layer': 'XREF$0$A-DOOR'})
    b.add_arc((200, 100), 60, 300, 40, dxfattribs={'layer': '0', **DOWN})
    b.add_circle((320, 80), 25)
    b.add_ellipse((250, 200), major_axis=(80, 30), ratio=0.4, start_param=0.5, end_param=4)
    b.add_ellipse((250, 200), major_axis=(50, 0), ratio=0.5, dxfattribs=DOWN)
    b.add_ellipse((250, 200), major_axis=(70, 20), ratio=0.3, start_param=0.4, end_param=2, dxfattribs=DOWN)
    b.add_lwpolyline([(0, 0, 0.5), (100, 0, 0), (100, 80, -0.3), (0, 80, 1)], format='xyb', close=True)
    b.add_lwpolyline([(10, 10, 0.4), (60, 20, 0)], format='xyb', dxfattribs={'elevation': 12, **DOWN})
    b.add_polyline2d([(0, 0, 0.2), (50, 60, 0), (90, 10, 0)], format='xyb', close=True)
    b.add_polyline3d([(0, 0, 0), (50, 60, 10), (90, 10, 20)])
    b.add_solid([(0, 0), (40, 0), (0, 30), (40, 30)])
    b.add_3dface([(0, 0), (40, 0), (40, 30), (0, 30)])
    control = [(0, 0), (100, 200), (200, -100), (300, 80), (400, 0)]
    b.add_open_spline(control, degree=3)
    b.add_rational_spline(control, weights=[1, 3, 1, 2, 1], degree=3)
    b.add_leader([(0, 0), (30, 40), (80, 40)])
    b.add_mline([(0, 0), (300, 0), (300, 200)], dxfattribs={'scale_factor': 20})
    h = b.add_hatch(color=2)
    h.paths.add_polyline_path([(0, 0, 0.3), (120, 0, 0), (120, 90, 0), (0, 90, 0)], is_closed=True)
    h = b.add_hatch(color=3)
    e = h.paths.add_edge_path()
    e.add_line((0, 0), (100, 0))
    e.add_arc((100, 50), 50, -90, 90, ccw=True)
    e.add_line((100, 100), (0, 100))
    e.add_arc((0, 50), 50, 270, 90, ccw=False)
    h = b.add_hatch(color=5)
    e = h.paths.add_edge_path()
    e.add_arc((0, 50), 50, 20, 100, ccw=False)
    e.add_ellipse((60, 60), major_axis=(50, 10), ratio=0.5, start_angle=30, end_angle=140, ccw=False)
    h = b.add_hatch(color=4)
    h.paths.add_edge_path().add_ellipse((60, 60), major_axis=(50, 10), ratio=0.5, start_angle=0, end_angle=360, ccw=True)
    h = b.add_hatch(color=6)
    e = h.paths.add_edge_path()
    e.add_spline(control_points=[(0, 0), (40, 90), (120, 90), (160, 0)], degree=3, knot_values=[0, 0, 0, 0, 1, 1, 1, 1])
    e.add_line((160, 0), (0, 0))
    b.add_point((5, 5))

    # Nested, turned, mirrored and stretched placements.
    n = doc.blocks.new('NEST')
    n.add_blockref('SHAPES', (1000, 0), dxfattribs={'rotation': 30, 'layer': 'FURN'})
    n.add_blockref('SHAPES', (0, 1000), dxfattribs={'xscale': -1, 'layer': '0'})
    n.add_line((0, 0), (10, 10), dxfattribs={'layer': '0'})
    n.add_text('실명', height=250, rotation=15, dxfattribs={'layer': 'TEXT'}).set_placement((300, 400))
    n.add_mtext('{\\fGulim|b0;회의실}\\P\\A1;A\\S1^2;', dxfattribs={'char_height': 200, 'insert': (50, 60), 'rotation': 90})

    msp = doc.modelspace()
    msp.add_blockref('NEST', (10000, 20000), dxfattribs={'rotation': 75, 'xscale': 2, 'yscale': 2, 'zscale': 2, 'layer': '벽체'})
    msp.add_blockref('NEST', (-5000, 300), dxfattribs={'xscale': 1.5, 'yscale': -0.5, 'rotation': 20})
    msp.add_blockref('NEST', (4000, -7000), dxfattribs={'rotation': 40, **DOWN})
    grid = msp.add_blockref('SHAPES', (30000, 0), dxfattribs={'rotation': 25, 'xscale': 0.5, 'yscale': 0.5, 'zscale': 0.5})
    grid.grid(size=(2, 3), spacing=(700, 900))
    tag = msp.add_blockref('SHAPES', (0, 40000))
    tag.add_attrib('ROOM', '사무실-1', (120, 40100), dxfattribs={'height': 300, 'layer': 'TEXT'})
    centred = msp.add_text('60%%d %%c100', height=100)
    centred.set_placement((50, 60), align=ezdxf.enums.TextEntityAlignment.MIDDLE_CENTER)
    centred.dxf.insert = (-130, 10)  # CAD programs store the left end here, which is not the anchor.

    msp.add_linear_dim(base=(0, -900), p1=(0, 0), p2=(3000, 0), dimstyle='EZDXF', override={'dimtxt': 100, 'dimasz': 60}).render()

    # Not visible: a frozen insert hides all of its content, a switched-off one only its own layer.
    msp.add_blockref('NEST', (0, 0), dxfattribs={'layer': 'FROZEN'})
    msp.add_blockref('SHAPES', (0, 90000), dxfattribs={'layer': 'OFF'})
    msp.add_line((0, 0), (1, 1), dxfattribs={'layer': 'OFF'})
    msp.add_line((0, 0), (1, 1), dxfattribs={'invisible': 1})
    return doc


def samples(entity):
    """Five points of every stretch, at equal steps of its parameter."""
    kind = entity.dxftype()
    if kind == 'LINE':
        return [[entity.dxf.start.lerp(entity.dxf.end, i / 4) for i in range(5)]]
    if kind in ('ARC', 'CIRCLE'):
        a, b = (entity.dxf.start_angle, entity.dxf.end_angle) if kind == 'ARC' else (0, 360)
        b += 360 if b <= a else 0
        return [list(entity.vertices([a + (b - a) * i / 4 for i in range(5)]))]
    if kind == 'ELLIPSE':
        a, b = entity.dxf.start_param, entity.dxf.end_param
        b += math.tau if b <= a else 0
        return [list(entity.vertices([a + (b - a) * i / 4 for i in range(5)]))]
    if kind == 'SOLID':
        w = entity.wcs_vertices(close=True)
        return [[p.lerp(q, i / 4) for i in range(5)] for p, q in zip(w, w[1:])]
    if kind == '3DFACE':
        w = entity.wcs_vertices(close=True)
        return [[p.lerp(q, i / 4) for i in range(5)] for p, q in zip(w, w[1:])]
    if kind == 'LEADER':
        w = [Vec3(v) for v in entity.vertices]
        return [[p.lerp(q, i / 4) for i in range(5)] for p, q in zip(w, w[1:])]
    if kind in ('LWPOLYLINE', 'POLYLINE', 'MLINE'):
        return [s for part in entity.virtual_entities() for s in samples(part)]
    if kind == 'HATCH':
        return [s for path in entity.paths for s in hatch_samples(path)]
    return None


def steps(a, b):
    return [a + (b - a) * i / 4 for i in range(5)]


def hatch_samples(path):
    if hasattr(path, 'vertices'):
        for (x1, y1, bulge), (x2, y2, _) in zip(path.vertices, [*path.vertices[1:], path.vertices[0]]):
            if bulge:
                centre, a, b, radius = bulge_to_arc((x1, y1), (x2, y2), bulge)
                yield [Vec3(centre) + Vec3.from_angle(t, radius) for t in steps(a, b + (math.tau if b <= a else 0))]
            else:
                yield [Vec3(x1, y1).lerp(Vec3(x2, y2), i / 4) for i in range(5)]
        return
    for edge in path.edges:
        if edge.EDGE_TYPE == 'LineEdge':
            yield [Vec3(edge.start).lerp(Vec3(edge.end), i / 4) for i in range(5)]
        elif edge.EDGE_TYPE == 'ArcEdge':
            a, b = edge.start_angle, edge.end_angle
            yield [Vec3(v) for v in edge.construction_tool().vertices(steps(a, b + (360 if b <= a else 0)))]
        elif edge.EDGE_TYPE == 'EllipseEdge':
            tool = edge.construction_tool()
            yield list(tool.vertices(steps(tool.start_param, tool.end_param)))


def curve(entity):
    """Points on a spline: the entity itself, or the first edge of a hatch."""
    spline = entity.paths[0].edges[0] if entity.dxftype() == 'HATCH' else entity
    return spline.construction_tool().approximate(40)


def is_full(entity):
    """Closed curves have no start that two programs must agree on."""
    kind = entity.dxftype()
    if kind == 'HATCH':
        edges = getattr(entity.paths[0], 'edges', [])
        return len(edges) == 1 and edges[0].EDGE_TYPE == 'EllipseEdge'
    return kind == 'CIRCLE' or (kind == 'ELLIPSE' and math.isclose(abs(entity.dxf.end_param - entity.dxf.start_param), math.tau))


def expected(doc):
    """Visible objects of model space. Points are sampled in the block and moved by the matrices of ezdxf."""
    layers = {layer.dxf.name: layer for layer in doc.layers}
    shapes, texts = [], []

    def visit(entity, path, inherited, m):
        layer = inherited if entity.dxf.layer == '0' and inherited else entity.dxf.layer
        here = [*path, entity.source_of_copy.dxf.handle if entity.source_of_copy else entity.dxf.handle]
        if layers[layer].is_frozen() or entity.dxf.invisible:
            return
        kind = entity.dxftype()

        def moved(points):
            return [[round(p.x, 4), round(p.y, 4)] for p in m.transform_vertices(points)]

        if kind == 'INSERT':
            for cell in entity.multi_insert() if entity.mcount > 1 else [entity]:
                for child in entity.block():
                    visit(child, here, layer, cell.matrix44() @ m)
            for attrib in entity.attribs:
                visit(attrib, path, inherited, m)
            return
        if kind == 'DIMENSION':
            for child in entity.get_geometry_block():
                visit(child, here, layer, m)
            return
        if layers[layer].is_off() or kind == 'POINT':
            return
        if kind == 'MTEXT':
            texts.append({'path': here, 'layer': layer, 'at': moved([entity.dxf.insert])[0]})
        elif kind in ('TEXT', 'ATTRIB'):
            _, p1, p2 = entity.get_placement()
            texts.append({'path': here, 'layer': layer, 'at': moved([entity.ocs().to_wcs(p1 if p2 is None else p2)])[0]})
        else:
            exact = samples(entity)
            if kind == 'HATCH' and any(e.EDGE_TYPE == 'SplineEdge' for p in entity.paths for e in getattr(p, 'edges', [])):
                exact = None
            shapes.append({
                'path': here, 'type': kind, 'layer': layer, **({'full': True} if is_full(entity) else {}),
                **({'samples': [moved(s) for s in exact]} if exact else {'curve': moved(curve(entity))}),
            })

    for entity in doc.modelspace():
        visit(entity, [], None, Matrix44())
    return {'shapes': shapes, 'texts': texts}


if __name__ == '__main__':
    outputs = {}
    for name, version, encoding in (('plan-r2000-cp949', 'R2000', 'cp949'), ('plan-r2018-utf8', 'R2018', 'utf-8')):
        document = build(version, encoding)
        document.saveas(HERE / f'{name}.dxf')
        result = expected(ezdxf.readfile(HERE / f'{name}.dxf'))
        text = json.dumps(result, ensure_ascii=False, separators=(',', ':')) + '\n'
        # Both files hold the same drawing, so one set of coordinates serves both.
        assert outputs.setdefault('plan', text) == text
        print(name, len(result['shapes']), 'shapes', len(result['texts']), 'texts')
    (HERE / 'plan.expected.json').write_text(outputs['plan'], encoding='utf-8')
