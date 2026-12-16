using System;
using System.IO;
using Effekseer;
using Effekseer.Data;
using Effekseer.Data.Value;

// Builds the game's Effekseer effects (client/fx/*.efk) from code, with the editor's own data model
// and exporter. Units: metres and frames (60 a second). Textures are the game's own fx sprites.
//   dotnet fx.dll <client/fx dir> <client/textures/fx dir>   (how to build it: tools/fx/fx.csproj)
class P
{
  static string Tex;
  static void R(FloatWithRandom f, float a, float b) { f.SetMin(a); f.SetMax(b); }
  static void R(IntWithRandom f, int a, int b) { f.SetMin(a); f.SetMax(b); }
  static void V(Vector3DWithRandom v, float x0, float x1, float y0, float y1, float z0, float z1) { R(v.X, x0, x1); R(v.Y, y0, y1); R(v.Z, z0, z1); }
  static void C(ColorWithRandom c, int r, int g, int b, int a) { c.SetMin(r, g, b, a); c.SetMax(r, g, b, a); }

  /// One sprite emitter: `n` sprites, all at once (or spread over `spread` frames), living life0..life1 frames.
  static Node Emit(NodeBase parent, string name, string tex, int n, int life0, int life1, AlphaBlendType blend, float spread = 0)
  {
    var e = parent.AddChild();
    e.Name.SetValue(name);
    e.CommonValues.MaxGeneration.Value.SetValue(n);
    R(e.CommonValues.Life, life0, life1);
    R(e.CommonValues.Generation.GenerationTime, spread > 0 ? spread / n : 0.0001f, spread > 0 ? spread / n : 0.0001f);
    e.RendererCommonValues.ColorTexture.SetAbsolutePath(System.IO.Path.Combine(Tex, tex));
    e.RendererCommonValues.AlphaBlend.SetValue(blend);
    e.RendererCommonValues.ZTest.SetValue(true);
    e.RendererCommonValues.ZWrite.SetValue(false);
    e.RendererCommonValues.Filter.SetValue(RendererCommonValues.FilterType.Linear);
    e.RendererCommonValues.Wrap.SetValue(RendererCommonValues.WrapType.Clamp);
    e.DrawingValues.Type.SetValue(RendererValues.ParamaterType.Sprite);
    e.DrawingValues.Sprite.Billboard.SetValue(RendererValues.BillboardType.Billboard);
    return e;
  }
  static void Move(Node e, float vx, float vy0, float vy1, float vz, float gravity = 0, float drag = 0)
  {
    e.LocationValues.Type.SetValue(LocationValues.ParamaterType.PVA);
    V(e.LocationValues.PVA.Velocity, -vx, vx, vy0, vy1, -vz, vz);
    if (gravity != 0) V(e.LocationValues.PVA.Acceleration, 0, 0, -gravity, -gravity, 0, 0);
  }
  static void Spin(Node e, float speed)
  {
    e.RotationValues.Type.SetValue(RotationValues.ParamaterType.PVA);
    V(e.RotationValues.PVA.Rotation, 0, 0, 0, 0, -180, 180);
    V(e.RotationValues.PVA.Velocity, 0, 0, 0, 0, -speed, speed);
  }
  static void Grow(Node e, float s0a, float s0b, float s1a, float s1b)
  {
    e.ScalingValues.Type.SetValue(ScaleValues.ParamaterType.SingleEasing);
    R(e.ScalingValues.SingleEasing.Start, s0a, s0b);
    R(e.ScalingValues.SingleEasing.End, s1a, s1b);
    e.ScalingValues.SingleEasing.StartSpeed.SetValue(EasingStart.StartRapidly2);
    e.ScalingValues.SingleEasing.EndSpeed.SetValue(EasingEnd.EndSlowly2);
  }
  static void Size(Node e, float x0, float x1, float y0, float y1)
  {
    e.ScalingValues.Type.SetValue(ScaleValues.ParamaterType.Fixed);
    e.ScalingValues.Fixed.Scale.X.SetValue((x0 + x1) / 2); e.ScalingValues.Fixed.Scale.Y.SetValue((y0 + y1) / 2); e.ScalingValues.Fixed.Scale.Z.SetValue(1);
  }
  static void Fade(Node e, int r0, int g0, int b0, int a0, int r1, int g1, int b1, int a1)
  {
    e.DrawingValues.ColorAll.Type.SetValue(StandardColorType.Easing);
    C(e.DrawingValues.ColorAll.Easing.Start, r0, g0, b0, a0);
    C(e.DrawingValues.ColorAll.Easing.End, r1, g1, b1, a1);
    e.DrawingValues.ColorAll.Easing.StartSpeed.SetValue(EasingStart.StartRapidly1);
    e.DrawingValues.ColorAll.Easing.EndSpeed.SetValue(EasingEnd.EndSlowly1);
  }
  static void Sphere(Node e, float r0, float r1)
  {
    e.GenerationLocationValues.Type.SetValue(GenerationLocationValues.ParameterType.Sphere);
    R(e.GenerationLocationValues.Sphere.Radius, r0, r1);
    R(e.GenerationLocationValues.Sphere.RotationX, -180, 180);
    R(e.GenerationLocationValues.Sphere.RotationY, -180, 180);
  }
  static void Fresh() { Core.New(); while (Core.Root.Children.Count > 0) Core.Root.RemoveChild(Core.Root.Children.Internal[0]); }   // (New() adds a plain white sprite)
  static void Streak(Node e) => e.DrawingValues.Sprite.Billboard.SetValue(RendererValues.BillboardType.DirectionalBillboard);

  static void Save(string dir, string name)
  {
    var path = System.IO.Path.Combine(dir, name + ".efk");
    Core.Root.SetFullPath(System.IO.Path.GetFullPath(path));
    File.WriteAllBytes(path, new Effekseer.Binary.Exporter().Export(Core.Root, 1.0f));
    Console.WriteLine($"{name}.efk {new FileInfo(path).Length} bytes");
  }

  static int Main(string[] a)
  {
    var dir = System.IO.Path.GetFullPath(a[0]); Tex = System.IO.Path.GetFullPath(a[1]);
    Directory.CreateDirectory(dir);
    Core.Initialize("en");

    // A round into dirt or grass: a brown puff that billows and settles, and grit thrown up that falls back.
    Fresh();
    { var d = Emit(Core.Root, "dust", "smoke1.png", 4, 45, 70, AlphaBlendType.Blend, 3);
      Move(d, 0.007f, 0.01f, 0.025f, 0.007f); Spin(d, 0.6f); Grow(d, 0.22f, 0.32f, 1.1f, 1.5f); Fade(d, 92, 76, 56, 235, 112, 98, 78, 0);
      var k = Emit(Core.Root, "kick", "dirt.png", 6, 18, 28, AlphaBlendType.Blend);
      Move(k, 0.03f, 0.08f, 0.15f, 0.03f, 0.0045f); Streak(k); Size(k, 0.07f, 0.07f, 0.3f, 0.3f); Fade(k, 74, 60, 44, 255, 74, 60, 44, 0);
      var g = Emit(Core.Root, "grit", "dirt.png", 10, 28, 42, AlphaBlendType.Blend);
      Move(g, 0.04f, 0.05f, 0.11f, 0.04f, 0.0045f); Spin(g, 8); Size(g, 0.07f, 0.07f, 0.07f, 0.07f); Fade(g, 66, 54, 40, 255, 66, 54, 40, 0); }
    Save(dir, "impact_dirt");

    // A round into something hard (a wall, a car, a rock): a spray of sparks, chips and a grey puff.
    Fresh();
    { var s = Emit(Core.Root, "sparks", "glow.png", 8, 7, 14, AlphaBlendType.Add);
      Move(s, 0.12f, 0.02f, 0.14f, 0.12f, 0.004f); Streak(s); Size(s, 0.05f, 0.05f, 0.3f, 0.3f); Fade(s, 255, 236, 180, 255, 255, 120, 30, 0);
      var d = Emit(Core.Root, "dust", "smoke2.png", 2, 30, 45, AlphaBlendType.Blend);
      Move(d, 0.005f, 0.006f, 0.015f, 0.005f); Spin(d, 0.6f); Grow(d, 0.1f, 0.16f, 0.5f, 0.7f); Fade(d, 150, 146, 138, 190, 160, 156, 148, 0);
      var c = Emit(Core.Root, "chips", "dirt.png", 6, 22, 34, AlphaBlendType.Blend);
      Move(c, 0.04f, 0.03f, 0.08f, 0.04f, 0.0045f); Spin(c, 10); Size(c, 0.035f, 0.035f, 0.035f, 0.035f); Fade(c, 110, 108, 102, 255, 110, 108, 102, 0); }
    Save(dir, "impact_hard");

    // A round into somebody: a short dark mist, no more.
    Fresh();
    { var m = Emit(Core.Root, "mist", "puff.png", 2, 16, 24, AlphaBlendType.Blend);
      Move(m, 0.006f, 0.0f, 0.008f, 0.006f); Spin(m, 0.5f); Grow(m, 0.08f, 0.12f, 0.35f, 0.5f); Fade(m, 96, 10, 10, 170, 70, 8, 8, 0); }
    Save(dir, "impact_body");

    // Smoke off a muzzle after a shot: a pale wisp that rises, spreads and thins.
    Fresh();
    { var w = Emit(Core.Root, "wisp", "smoke3.png", 3, 45, 75, AlphaBlendType.Blend, 4);
      Move(w, 0.002f, 0.004f, 0.01f, 0.002f); Spin(w, 0.4f); Grow(w, 0.05f, 0.08f, 0.35f, 0.5f); Fade(w, 210, 208, 204, 70, 220, 218, 214, 0); }
    Save(dir, "muzzle_smoke");

    // An explosion's heart (client/main.js boomFx keeps the dirt, the dust skirt, the smoke column and
    // the scorch): a white-hot flash, a fireball that rolls up and cools to soot, and a burst of sparks.
    // Built for a blast 6 m across; played scaled to the blast's size.
    Fresh();
    { var f = Emit(Core.Root, "flash", "puff.png", 2, 6, 6, AlphaBlendType.Add);
      Grow(f, 2.2f, 2.6f, 4.6f, 5.4f); Fade(f, 255, 246, 214, 255, 255, 190, 90, 0); Spin(f, 0.5f);
      f.LocationValues.Fixed.Location.Y.SetValue(1.3f);
      var b = Emit(Core.Root, "fireball", "fire.png", 14, 30, 50, AlphaBlendType.Blend, 3);
      Sphere(b, 0.3f, 1.2f); Move(b, 0.03f, 0.025f, 0.055f, 0.03f); R(b.LocationValues.PVA.Location.Y, 0.7f, 1.3f); Spin(b, 1.2f); Grow(b, 1.4f, 2.0f, 3.4f, 4.6f);
      Fade(b, 255, 236, 170, 255, 70, 42, 30, 0);
      var h = Emit(Core.Root, "core", "puff.png", 8, 14, 22, AlphaBlendType.Add, 2);
      Sphere(h, 0.1f, 0.7f); Move(h, 0.02f, 0.01f, 0.04f, 0.02f); R(h.LocationValues.PVA.Location.Y, 0.6f, 1.1f); Spin(h, 1.5f); Grow(h, 0.8f, 1.2f, 2.0f, 2.8f);
      Fade(h, 255, 214, 120, 230, 255, 90, 20, 0);
      var s = Emit(Core.Root, "sparks", "glow.png", 34, 24, 52, AlphaBlendType.Add);
      Move(s, 0.28f, 0.08f, 0.34f, 0.28f, 0.005f); R(s.LocationValues.PVA.Location.Y, 0.5f, 0.9f); Streak(s); Size(s, 0.06f, 0.06f, 0.55f, 0.55f); Fade(s, 255, 230, 160, 255, 255, 110, 30, 0); }
    Save(dir, "explosion");
    return 0;
  }
}
