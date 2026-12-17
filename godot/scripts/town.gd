## The buildings near you in full detail, built by the server with the web client's own code
## (server/gchunk.js): walls in brick, block, siding and metal, roofs with their trim, porches, shop fronts,
## rooms and what's in them. One 160 m chunk at a time, nearest first, fetched from /gmap/chunk; world.gd
## hides its plain boxes in a chunk once its detail is in.
extends Node3D

const CHUNK := 160.0
var detail_r := 420.0       # chunks within this distance get their detail
var base_http := ""
var chunks := {}            # Vector2i -> MeshInstance3D (null while it's on its way)
var busy := false
var mats := {}
var stats := {"chunks": 0, "verts": 0, "ms_build": 0.0}

func start(base: String) -> void:
	base_http = base
	_materials()

func has_detail(key: Vector2i) -> bool:
	return chunks.get(key) != null

## Called each frame with where the player is.
func update(px: float, pz: float) -> void:
	if base_http == "": return
	var cx := int(floor(px / CHUNK)); var cz := int(floor(pz / CHUNK))
	var r := int(ceil(detail_r / CHUNK))
	var best := Vector2i(); var best_d := INF
	for dz in range(-r, r + 1):
		for dx in range(-r, r + 1):
			var key := Vector2i(cx + dx, cz + dz)
			var d := Vector2((key.x + 0.5) * CHUNK - px, (key.y + 0.5) * CHUNK - pz).length()
			if d > detail_r or chunks.has(key): continue
			if d < best_d: best_d = d; best = key
	if not busy and best_d < INF: _fetch(best)
	for key in chunks.keys():
		var d := Vector2((key.x + 0.5) * CHUNK - px, (key.y + 0.5) * CHUNK - pz).length()
		if d > detail_r + 120.0 and chunks[key] != null:
			chunks[key].queue_free(); chunks.erase(key)

func _fetch(key: Vector2i) -> void:
	busy = true
	chunks[key] = null
	var req := HTTPRequest.new()
	req.accept_gzip = true
	req.body_size_limit = 64 * 1024 * 1024
	req.timeout = 60.0
	add_child(req)
	var err := req.request(base_http + "/gmap/chunk?c=%d,%d" % [key.x, key.y])
	if err != OK:
		req.queue_free(); chunks.erase(key); busy = false; return
	var res: Array = await req.request_completed
	req.queue_free()
	busy = false
	if res[0] != HTTPRequest.RESULT_SUCCESS or res[1] != 200:
		chunks.erase(key); return
	var t0 := Time.get_ticks_usec()
	var list = bytes_to_var(res[3])
	if typeof(list) != TYPE_ARRAY:
		chunks.erase(key); return
	var mesh := ArrayMesh.new()
	for part in list:
		var name: String = part[0]
		var arrays := []
		arrays.resize(Mesh.ARRAY_MAX)
		arrays[Mesh.ARRAY_VERTEX] = part[1]
		arrays[Mesh.ARRAY_NORMAL] = part[2]
		arrays[Mesh.ARRAY_COLOR] = part[3]
		if part[4] != null: arrays[Mesh.ARRAY_TEX_UV] = part[4]
		arrays[Mesh.ARRAY_INDEX] = part[5]
		mesh.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES, arrays)
		mesh.surface_set_material(mesh.get_surface_count() - 1, mats.get(name, mats["plain"]))
		stats.verts += part[1].size()
	if not chunks.has(key):   # (dropped while it was on its way)
		return
	var mi := MeshInstance3D.new()
	mi.mesh = mesh
	add_child(mi)
	chunks[key] = mi
	stats.chunks += 1
	stats.ms_build += (Time.get_ticks_usec() - t0) / 1000.0

# ---------------------------------------------------------------- materials
# The same looks as the web client's (client/worldview.js): photo-scanned walls tinted by the building's
# colour ("photo"), painted walls that take their colour from the building and only their surface from
# the photo ("paint"), roofs laid in world space down the slopes, dark mirror-like glass.
const WALL_SHADER := """
shader_type spatial;
render_mode cull_back;
uniform sampler2D tex : source_color, filter_linear_mipmap_anisotropic, repeat_enable;
uniform sampler2D nrm : hint_normal, filter_linear_mipmap, repeat_enable;
uniform bool use_nrm = false;
uniform float rep = 2.0;
uniform int mode = 0;          // 0 photo, tinted; 1 paint; 2 roof (world space)
uniform float tint = 0.5;
uniform float avg = 0.2;
uniform float grain = 0.7;
uniform float lift = 1.0;
uniform float rough = 0.9;
uniform float metal = 0.0;
varying vec3 wp;
varying vec3 wn;
void vertex() { wp = (MODEL_MATRIX * vec4(VERTEX, 1.0)).xyz; wn = NORMAL; }
void fragment() {
	vec2 uv = UV * rep;
	if (mode == 2) {   // down the slope: the roof's ribs or courses run with the fall of it
		vec2 fall = normalize(wn.xz + vec2(1e-4));
		uv = vec2(dot(wp.xz, vec2(-fall.y, fall.x)), dot(wp.xz, fall)) / rep;
	}
	vec3 t = texture(tex, uv).rgb * lift;
	vec3 c = COLOR.rgb;
	if (mode == 0) {
		float vl = max(dot(c, vec3(0.3, 0.59, 0.11)), 0.05);
		ALBEDO = t * mix(vec3(1.0), c / vl * 0.62, tint) * 1.25;
	} else {
		float l = dot(t, vec3(0.3, 0.59, 0.11)) / avg;
		ALBEDO = c * 0.9 * clamp(mix(1.0, l, grain), 0.4, 1.3);
	}
	ROUGHNESS = rough;
	METALLIC = metal;
	if (use_nrm) { NORMAL_MAP = texture(nrm, uv).rgb; }
}
"""

func _materials() -> void:
	var sh := Shader.new()
	sh.code = WALL_SHADER
	var mobile := OS.has_feature("mobile")
	var mk := func(tex: String, rep: float, mode: int, opts := {}) -> ShaderMaterial:
		var m := ShaderMaterial.new()
		m.shader = sh
		m.set_shader_parameter("tex", load("res://textures/pbr/%s.jpg" % tex))
		if not mobile and ResourceLoader.exists("res://textures/pbr/%s_n.jpg" % tex):
			m.set_shader_parameter("nrm", load("res://textures/pbr/%s_n.jpg" % tex))
			m.set_shader_parameter("use_nrm", true)
		m.set_shader_parameter("rep", rep)
		m.set_shader_parameter("mode", mode)
		for k in opts: m.set_shader_parameter(k, opts[k])
		return m
	mats["brick"] = mk.call("brick", 2.4, 0, {"tint": 0.25, "rough": 0.92})
	mats["metal"] = mk.call("metal", 2.0, 0, {"tint": 0.65, "rough": 0.55, "metal": 0.3})
	mats["planks"] = mk.call("planks", 2.0, 0, {"tint": 0.35, "lift": 1.7, "rough": 0.92})
	mats["siding"] = mk.call("siding", 2.2, 1, {"avg": 0.0538})
	mats["stucco"] = mk.call("stucco", 1.5, 1, {"avg": 0.4194, "rough": 0.95})
	mats["block"] = mk.call("block", 2.0, 1, {"avg": 0.0517, "rough": 0.95})
	mats["liner"] = mk.call("metal", 2.0, 1, {"avg": 0.18, "grain": 0.55, "rough": 0.78})
	mats["boards"] = mk.call("planks", 2.0, 1, {"avg": 0.0638, "grain": 0.42, "rough": 0.78})
	mats["roof"] = mk.call("metal", 1.8, 2, {"avg": 0.18, "grain": 0.6, "rough": 0.6, "metal": 0.25})
	mats["shingles"] = mk.call("shingles", 3.2, 2, {"avg": 0.1062, "grain": 0.8, "rough": 0.92})
	var plain := StandardMaterial3D.new()
	plain.vertex_color_use_as_albedo = true
	plain.roughness = 0.95
	mats["plain"] = plain
	for k in ["office", "furn", "yard", "decor", "ceiltile", "vct", "concrete"]: mats[k] = plain
	var glass := StandardMaterial3D.new()
	glass.albedo_color = Color(0.27, 0.36, 0.46)
	glass.metallic = 1.0
	glass.roughness = 0.08
	mats["panes"] = glass
	var lit := glass.duplicate()
	lit.emission_enabled = true
	lit.emission = Color(1.0, 0.74, 0.42)
	lit.emission_energy_multiplier = 0.0
	mats["litpanes"] = lit
	var glow := StandardMaterial3D.new()
	glow.vertex_color_use_as_albedo = true
	glow.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	mats["glow"] = glow; mats["skyglass"] = glow; mats["lamps"] = glow
