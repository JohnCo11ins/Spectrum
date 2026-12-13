-- Assembles a preview sent by preview.py (edit mode only; nothing is uploaded).
local AS = game:GetService("AssetService")
local b64 = {}
do local s = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/" for i = 1, 64 do b64[string.byte(s, i)] = i - 1 end end
local function decode(parts)
  local s = table.concat(parts)
  local n = #s
  local pad = (string.sub(s, -2) == "==") and 2 or ((string.sub(s, -1) == "=") and 1 or 0)
  local out = buffer.create(n // 4 * 3 - pad)
  local o = 0
  for i = 1, n, 4 do
    local a, b, c, d = string.byte(s, i, i + 3)
    local v = b64[a] * 262144 + b64[b] * 4096 + (b64[c] or 0) * 64 + (b64[d] or 0)
    if o < buffer.len(out) then buffer.writeu8(out, o, v // 65536) end
    if o + 1 < buffer.len(out) then buffer.writeu8(out, o + 1, (v // 256) % 256) end
    if o + 2 < buffer.len(out) then buffer.writeu8(out, o + 2, v % 256) end
    o += 3
  end
  return out
end
_G.pvImages = _G.pvImages or {}
local function image(key)
  if _G.pvImages[key] then return _G.pvImages[key] end
  local parts = _G.pv[key]
  if not parts then return nil end
  local buf = decode(parts)
  local img = AS:CreateEditableImage({ Size = Vector2.new(512, 512) })
  img:WritePixelsBuffer(Vector2.zero, Vector2.new(512, 512), buf)
  _G.pvImages[key] = img
  _G.pv[key] = nil
  return img
end
local old = workspace:FindFirstChild("Preview___NAME__")
if old then old:Destroy() end
local model = Instance.new("Model")
model.Name = "Preview___NAME__"
local origin = Vector3.new(__O__)
local count = 0
for _, mat in ipairs({ __MATS__ }) do
  local buf = decode(_G.pv["mesh_" .. mat])
  _G.pv["mesh_" .. mat] = nil
  local nf = buffer.len(buf) // 4
  local nv = nf // 8
  local em = AS:CreateEditableMesh()
  local minv, maxv = Vector3.new(math.huge, math.huge, math.huge), Vector3.new(-math.huge, -math.huge, -math.huge)
  local vs, ns, us = {}, {}, {}
  for i = 0, nv - 1 do
    local p = Vector3.new(buffer.readf32(buf, i * 12), buffer.readf32(buf, i * 12 + 4), buffer.readf32(buf, i * 12 + 8))
    minv = minv:Min(p) maxv = maxv:Max(p)
    vs[i] = em:AddVertex(p)
    local no = nv * 12
    ns[i] = em:AddNormal(Vector3.new(buffer.readf32(buf, no + i * 12), buffer.readf32(buf, no + i * 12 + 4), buffer.readf32(buf, no + i * 12 + 8)))
    local uo = nv * 24
    us[i] = em:AddUV(Vector2.new(buffer.readf32(buf, uo + i * 8), buffer.readf32(buf, uo + i * 8 + 4)))
  end
  for i = 0, nv - 1, 3 do
    local f = em:AddTriangle(vs[i], vs[i + 1], vs[i + 2])
    em:SetFaceNormals(f, { ns[i], ns[i + 1], ns[i + 2] })
    em:SetFaceUVs(f, { us[i], us[i + 1], us[i + 2] })
  end
  local mp = AS:CreateMeshPartAsync(Content.fromObject(em))
  mp.Name = mat
  mp.Anchored = true
  mp.CFrame = CFrame.new(origin + (minv + maxv) / 2)
  local col = image("tex_" .. mat .. "_color")
  if col then
    local sa = Instance.new("SurfaceAppearance")
    sa.ColorMapContent = Content.fromObject(col)
    local nm = image("tex_" .. mat .. "_normal")
    if nm then sa.NormalMapContent = Content.fromObject(nm) end
    sa.Parent = mp
  end
  if mat == "glass" then mp.Transparency = 0.35 mp.Reflectance = 0.2 end
  mp.Parent = model
  count += nv // 3
end
model.Parent = workspace
return "built " .. count .. " triangles"
