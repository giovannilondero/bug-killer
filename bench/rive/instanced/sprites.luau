-- The host packs one string per layer. See commands.ts for the wire format.
type Sprites = {
    image: Image?, sampler: ImageSampler,
    positions: VertexBuffer, uvs: VertexBuffer, triangles: TriangleBuffer,
    instances: MeshInstances, origin: {Vector}, span: Vector,
    tickets: {Vector}, widths: {Vector},
    commands: Property<string>?, drawn: Property<number>?,
}

local function init(self: Sprites, context: Context): boolean
    self.image = context:image("tiles")
    local vm = context:viewModel()
    if vm then
        self.commands = vm:getString("commands")
        self.drawn = vm:getNumber("drawn")
    end
    return true
end

local function draw(self: Sprites, renderer: Renderer)
    local src, image = self.commands, self.image
    if not src or not image then return end
    local data = src.value
    local n = #data / 10
    if n == 0 or n % 1 ~= 0 then return end
    -- The optional ticket atlas extends the original tile sheet to the right and below.
    -- Wait for the browser to finish decoding before reading its dimensions.
    local iw, ih = image.width, image.height
    if iw == 0 or ih == 0 then return end
    if #self.origin == 0 then
        for i = 0, 63 do
            self.origin[i+1] = Vector.xy((i % 8 * 128 + 4) / iw, (math.floor(i / 8) * 128 + 4) / ih)
        end
        self.span = Vector.xy(120/iw, 120/ih)
        for len = 1, 10 do self.widths[len] = Vector.xy(len * 12 / iw, 14 / ih) end
    end
    local columns = iw / 128
    local batch = self.instances
    batch:resize(n)
    local m = Mat2D.identity()
    for i = 0, n - 1 do
        local x1, x2, y1, y2, w1, w2, h1, h2, a, tile = string.byte(data, i * 10 + 1, i * 10 + 10)
        m.tx = ((x1 - 32) * 96 + x2 - 32) * .25 - 128
        m.ty = ((y1 - 32) * 96 + y2 - 32) * .25 - 128
        if tile == 96 then
            -- Slot and character count replace the dimensions for a whole ticket.
            local slot = (w1 - 32) * 96 + w2 - 32
            local len = h2 - 32
            local uv = self.tickets[slot + 1]
            if not uv then
                uv = Vector.xy((slot % columns * 128 + 4) / iw, (1025 + math.floor(slot / columns) * 16) / ih)
                self.tickets[slot + 1] = uv
            end
            m.xx, m.xy, m.yx, m.yy = len * 7.5, 0, 0, 8.75
            batch:set(i, m, 1, 0, uv, self.widths[len])
        else
            local w = ((w1 - 32) * 96 + w2 - 32) / 32
            local h = ((h1 - 32) * 96 + h2 - 32) / 32
            if a == 32 then
                m.xx, m.xy, m.yx, m.yy = w, 0, 0, h
            else
                local angle = (a - 32) * math.pi / 48
                local c, s = math.cos(angle), math.sin(angle)
                m.xx, m.xy, m.yx, m.yy = w * c, w * s, -h * s, h * c
            end
            batch:set(i, m, 1, 0, self.origin[tile - 31], self.span)
        end
    end
    renderer:drawImageMeshInstanced(image, self.sampler, self.positions, self.uvs, self.triangles, batch)
    local drawn = self.drawn
    if drawn then drawn.value = n end
end

return function(): Node<Sprites>
    local vertices, uvs, triangles = VertexBuffer(), VertexBuffer(), TriangleBuffer()
    vertices:add(Vector.xy(-.5, -.5), Vector.xy(.5, -.5), Vector.xy(.5, .5), Vector.xy(-.5, .5))
    uvs:add(Vector.xy(0, 0), Vector.xy(1, 0), Vector.xy(1, 1), Vector.xy(0, 1))
    triangles:add(0, 1, 2)
    triangles:add(0, 2, 3)
    return {
        init = init, draw = draw, image = nil, commands = nil, drawn = nil,
        sampler = ImageSampler("clamp", "clamp", "bilinear"),
        positions = vertices, uvs = uvs, triangles = triangles,
        instances = MeshInstances(), origin = {}, tickets = {}, widths = {}, span = Vector.xy(0, 0),
    }
end
