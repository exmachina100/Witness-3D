// Rhino command names in the command palette (beyond Plasticity; plan "Rhino-class parametric and
// NURBS", Serpentine3D's idea of answering to Rhino's names). Typing a Rhino command name or alias
// finds our command that does the same job; nothing else changes, no command line is added. Names
// come from McNeel's public command list (docs.mcneel.com); only the mapping is ours.

/** Rhino name (as Rhino spells it) -> our palette action. One Rhino name maps to one action. */
export const RHINO_NAMES = {
  // curves
  Line: 'draw:line', Polyline: 'draw:line', Rectangle: 'draw:rect', Circle: 'draw:circle', Arc: 'draw:arc',
  Ellipse: 'draw:ellipse', Polygon: 'draw:polygon', Curve: 'draw:cv', InterpCrv: 'draw:spline', Spiral: 'draw:spiral', Helix: 'draw:spiral',
  Offset: 'tool:offset-curve', OffsetCrv: 'tool:offset-curve', FilletCorners: 'tool:fillet-curve', ChamferCorners: 'tool:fillet-curve',
  BlendCrv: 'tool:bridge', MatchCrv: 'align-curve', ExtendCrv: 'extend', Extend: 'extend', Trim: 'trim', Split: 'split', Explode: 'explode',
  Dir: 'reverse', Flip: 'reverse-sheet', Rebuild: 'rebuild', RebuildUV: 'rebuild', Fair: 'rebuild', ChangeDegree: 'raise-degree',
  InsertKnot: 'insert-knot', RemoveKnot: 'insert-knot', InsertControlPoint: 'insert-knot', PointsOn: 'toggle-points', PointsOff: 'toggle-points',
  Project: 'tool:project', Pull: 'tool:project', Intersect: 'cut-curve', DupEdge: 'duplicate', DupBorder: 'boundary-edges', ShowEdges: 'view:continuity', History: 'view:recipes', HistoryView: 'view:recipes', EdgeContinuity: 'view:continuity',
  CurveBoolean: 'cut-curve', Text: 'text', TextObject: 'text', CurvatureGraph: 'view:curvature',
  // surfaces
  ExtrudeCrv: 'tool:extrude', ExtrudeSrf: 'tool:extrude', ExtrudeCrvTapered: 'tool:extrude', Revolve: 'tool:revolve', RailRevolve: 'tool:revolve',
  Loft: 'tool:loft', Sweep1: 'tool:sweep', Sweep2: 'tool:sweep', EdgeSrf: 'square', NetworkSrf: 'tool:patch', Patch: 'tool:patch',
  PlanarSrf: 'tool:patch', BlendSrf: 'tool:bridge-surface', FilletSrf: 'tool:bridge-surface', ChamferSrf: 'tool:bridge-surface',
  MatchSrf: 'align-surface', ExtendSrf: 'tool:extend-sheet', OffsetSrf: 'tool:thicken', Untrim: 'untrim', ShrinkTrimmedSrf: 'untrim',
  UnrollSrf: 'unwrap', Smash: 'unwrap', FlowAlongSrf: 'deform-curve', Flow: 'deform-curve', CageEdit: 'deform-curve', Bend: 'deform-curve',
  Pipe: 'tool:pipe', Isocurve: 'isoparam', ExtractIsocurve: 'isoparam', SubDivide: 'subdivide', ShrinkWrap: 'polysplines', ToNURBS: 'polysplines',
  // solids
  Box: 'tool:box', Cylinder: 'tool:cylinder', Sphere: 'tool:sphere', BooleanUnion: 'tool:boolean', BooleanDifference: 'tool:boolean',
  BooleanIntersection: 'tool:boolean', BooleanSplit: 'tool:boolean', FilletEdge: 'tool:fillet', VariableFilletEdge: 'tool:fillet',
  ChamferEdge: 'tool:fillet', BlendEdge: 'tool:fillet', Shell: 'tool:shell', Cap: 'tool:patch', PushPull: 'tool:pushpull',
  OffsetFace: 'tool:offset', MoveFace: 'tool:pushpull', DraftAngle: 'tool:draft', ExtractSrf: 'unjoin:faces', Join: 'join',
  Hole: 'tool:hole', RemoveFillets: 'remove-fillets', DeleteFace: 'tool:remove-face', MergeAllFaces: 'unify', MergeAllCoplanarFaces: 'unify',
  SplitFace: 'tool:imprint', WireCut: 'tool:cut', Slab: 'tool:thicken', Thicken: 'tool:thicken',
  // transform
  Move: 'tool:move', Copy: 'duplicate', Rotate: 'tool:rotate', Rotate3D: 'tool:rotate', Scale: 'tool:scale', Scale1D: 'tool:scale',
  Mirror: 'tool:mirror', Array: 'tool:rect-array', ArrayPolar: 'tool:radial-array', ArrayCrv: 'tool:curve-array', ArrayOnSrf: 'tool:face-array', Hatch: 'tool:pattern', PanelingTools: 'tool:pattern', Perforate: 'tool:pattern', ptPanelGrid: 'tool:pattern', CageEdit: 'tool:deform-cage', Cage: 'tool:deform-cage', Orient: 'place', Orient3Pt: 'place',
  Group: 'group', Ungroup: 'ungroup', Hide: 'hide', Show: 'unhide-all', Lock: 'lock', UnlockAll: 'unlock-all', Isolate: 'isolate',
  Block: 'create-instance', Insert: 'create-instance', ExplodeBlock: 'realize-instance',
  // analysis and output
  Zebra: 'view:zebra', EMap: 'view:reflection-check', DraftAngleAnalysis: 'view:draft', CurvatureAnalysis: 'view:surface-curvature',
  GCon: 'measure:continuity', Distance: 'measure:distance', Radius: 'measure:radius', Dim: 'dimension', Make2D: 'export:drawing',
  ClippingPlane: 'section', Section: 'section', Contour: 'section', Export: 'file:export', Import: 'import:step', SaveAs: 'file:save-as',
  Undo: 'undo', Redo: 'redo', Options: 'app:preferences', CPlane: 'plane:selection', Zoom: 'view:focus', SelAll: 'select:all', SelNone: 'select:none',
};

/** Rhino's own short aliases (default alias list), each pointing at a Rhino name above. */
export const RHINO_ALIASES = { L: 'Line', PL: 'Polyline', C: 'Circle', REC: 'Rectangle', CO: 'Copy', M: 'Move', MI: 'Mirror', RO: 'Rotate', SC: 'Scale', O: 'Offset', F: 'FilletEdge', E: 'ExtrudeCrv', BU: 'BooleanUnion', BD: 'BooleanDifference' };

const norm = s => s.toUpperCase().replace(/[^A-Z0-9]/g, '');

/** action -> [Rhino names], for showing which Rhino name matched. */
export const rhinoNamesOf = (() => {
  const by = {};
  for (const [name, action] of Object.entries(RHINO_NAMES)) (by[action] ??= []).push(name);
  return action => by[action] ?? [];
})();

/**
 * How well typed text `q` (any case) names `action` as a Rhino command: 0 = a Rhino name or alias
 * spelled whole, 1 = a Rhino name starting with it (3 letters or more, so short words still go to
 * our own labels first), else null. Returns { rank, name } so the palette can say which name it was.
 */
export function rhinoMatch(q, action) {
  const t = norm(q);
  if (!t) return null;
  const names = rhinoNamesOf(action);
  if (!names.length) return null;
  const alias = RHINO_ALIASES[t];
  if (alias && RHINO_NAMES[alias] === action && names.includes(alias)) return { rank: 0, name: alias };
  for (const n of names) if (norm(n) === t) return { rank: 0, name: n };
  if (t.length >= 3) for (const n of names) if (norm(n).startsWith(t)) return { rank: 1, name: n };
  return null;
}
