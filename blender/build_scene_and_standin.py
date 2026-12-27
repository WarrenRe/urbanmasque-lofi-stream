"""
Reproducible Blender Rig Contract & Asset Helper for UrbanMasque Lo-Fi Streamer Room.

When Warren provides his unrigged likeness .fbx, we run a non-destructive Blender
session on a versioned copy to:
  1. Preserve original UVs and mesh scale (human height ~1.75m, seated at Y/Z desk).
  2. Build an armature matching Three.js AvatarController.js bone names:
       Hips -> Spine -> Chest -> Neck -> Head -> Jaw
       Chest -> LeftUpperArm -> LeftForeArm / RightUpperArm -> RightForeArm
  3. Parent sleek over-ear studio headphones cleanly to the Head bone.
  4. Add optional 'jawOpen' shape key for crisp lip-sync alongside the Jaw bone.
  5. Export compressed GLB to public/models/avatar.glb.
"""

RIG_CONTRACT = {
    "required_bones": [
        "Hips",
        "Chest",
        "Neck",
        "Head",
        "Jaw",
        "LeftForeArm",
        "RightForeArm",
    ],
    "optional_morph_targets": ["jawOpen", "viseme_aa", "mouthOpen"],
    "headphones_parent_bone": "Head",
    "export_target": "../public/models/avatar.glb",
}
