# Graph Report - portafolio  (2026-12-12)

## Corpus Check
- Corpus is ~45,696 words - fits in a single context window. You may not need a graph.

## Summary
- 695 nodes · 1757 edges · 29 communities (25 shown, 4 thin omitted)
- Extraction: 98% EXTRACTED · 2% INFERRED · 0% AMBIGUOUS · INFERRED: 36 edges (avg confidence: 0.82)
- Token cost: 115,439 input · 0 output

## Community Hubs (Navigation)
- HUD Renderer
- Mux Server Routes
- Seed Data and Store
- Sample City Streets
- City Map Component
- Thumbnails and Drive Types
- Geo Math and GPX
- Plan Concepts and Glossary
- Post Drive Flow
- Gem Drive Pages and Components
- Player Control Handle
- Gems, Reviews and Collections
- DaVinci Macro Builder and Geometry
- Standalone HUD Prototype
- Track Sampling Helpers
- DCTL C Harness
- Browser Blob Storage
- Dependencies and App Shell
- TypeScript Config
- Drive Tables and Indexes
- Supabase Test Stubs
- Security Test Helpers
- Schema and Security Rules
- HUD Preview Screenshot
- Keystone Correction Figure
- Backend Stack Plan
- HUD Prototype UI Docs

## God Nodes (most connected - your core abstractions)
1. `DrivePage()` - 35 edges
2. `HudRenderer` - 27 edges
3. `GemPage()` - 26 edges
4. `useDB()` - 25 edges
5. `DriveCard()` - 20 edges
6. `commit()` - 19 edges
7. `react` - 19 edges
8. `ProfilePage()` - 17 edges
9. `categoryInfo()` - 17 edges
10. `gemById()` - 16 edges

## Surprising Connections (you probably didn't know these)
- `Keystone correction via level virtual shift-lens camera (homography)` --semantically_similar_to--> `Perspective road chevrons (pinhole camera projection)`  [INFERRED] [semantically similar]
  davinci-vertical-corrector/README.md → dashcam-hud/README.md
- `Glossary: Moment` --references--> `Moment (time-pinned comment)`  [EXTRACTED]
  gem-drive/README.md → dashcam-hud/PLAN.md
- `Glossary: Review` --references--> `Review (worth the drive / okay / skip)`  [EXTRACTED]
  gem-drive/README.md → dashcam-hud/PLAN.md
- `Glossary: Collection` --references--> `CollectionPage()`  [EXTRACTED]
  gem-drive/README.md → gem-drive/src/app/collection/[id]/page.tsx
- `Glossary: Drive` --references--> `DrivePage()`  [EXTRACTED]
  gem-drive/README.md → gem-drive/src/app/drive/[id]/page.tsx

## Import Cycles
- None detected.

## Hyperedges (group relationships)
- **Gem Drive core domain concepts** — dashcam_hud_plan_gem, dashcam_hud_plan_drive, dashcam_hud_plan_scout, dashcam_hud_plan_review, dashcam_hud_plan_moment, dashcam_hud_plan_collection [EXTRACTED 1.00]
- **Geometry reference and its checked ports** — davinci_vertical_corrector_readme_reference_py, davinci_vertical_corrector_readme_dctl_version, davinci_vertical_corrector_readme_fusion_macro, davinci_vertical_corrector_readme_build_macro, davinci_vertical_corrector_readme_dctl_harness, davinci_vertical_corrector_readme_render_demo [EXTRACTED 1.00]
- **Navigation guidance flow (instruction, ETA, AR chevrons, minimap)** — dashcam_hud_docs_preview_turn_instruction_banner, dashcam_hud_docs_preview_eta_panel, dashcam_hud_docs_preview_ar_route_chevrons, dashcam_hud_docs_preview_minimap [INFERRED 0.85]
- **Mux upload, privacy cut and signed playback flow** — gem_drive_src_lib_mux_client, gem_drive_readme_mux_api_routes, gem_drive_src_lib_mux_server, gem_drive_readme_upload_passcode, gem_drive_readme_hidden_route_start [EXTRACTED 1.00]
- **Supabase schema and local security checks** — gem_drive_supabase_migrations_0001_init, gem_drive_readme_local_stubs_sql, gem_drive_supabase_tests_rls, gem_drive_readme_drive_status_trigger [EXTRACTED 1.00]

## Communities (29 total, 4 thin omitted)

### Community 11 - "HUD Renderer"
Cohesion: 0.22
Nodes (5): HudRenderer, TrackState, Track, fmtClock(), fmtDist()

### Community 3 - "Mux Server Routes"
Cohesion: 0.09
Nodes (37): MuxClient, Asset, MuxEnv, MuxError, ProcessInput, ProcessResult, Upload, UploadGate (+29 more)

### Community 12 - "Seed Data and Store"
Cohesion: 0.12
Nodes (21): EdgeSpot, GemSeed, NodeId, CommentSeed, DriveSeed, MomentSeed, ReviewSeed, findEdge() (+13 more)

### Community 8 - "Sample City Streets"
Cohesion: 0.11
Nodes (23): Edge, RouteSegment, avenueLimit(), buildEdges(), cityStreetAt(), nearestSpot(), nodeIJ(), nodeXY() (+15 more)

### Community 14 - "City Map Component"
Cohesion: 0.13
Nodes (14): Gem, MapRoute, Props, fitView(), cityBounds(), cityGeoJSON(), block(), p() (+6 more)

### Community 10 - "Thumbnails and Drive Types"
Cohesion: 0.10
Nodes (20): HudOptions, Props, Cam, Layers, Quad, RGB, Units, Pose (+12 more)

### Community 6 - "Geo Math and GPX"
Cohesion: 0.10
Nodes (28): BuildOptions, Step, LatLon, XY, PathPoint, Sample, StepType, StreetLookup (+20 more)

### Community 15 - "Plan Concepts and Glossary"
Cohesion: 0.15
Nodes (14): Drive, User, drives table, profiles table, Drive (video post + GPS track), Moment (time-pinned comment), Scout (posting user), Glossary (plan words vs code names) (+6 more)

### Community 7 - "Post Drive Flow"
Cohesion: 0.11
Nodes (22): MuxProgress, Step, MuxConfig, MuxStage, MuxVideo, makeThumbnail(), PostPage(), publish() (+14 more)

### Community 0 - "Gem Drive Pages and Components"
Cohesion: 0.07
Nodes (97): Review, Tab, Tab, Category, Comment, DB, DriveSource, Follow (+89 more)

### Community 19 - "Gems, Reviews and Collections"
Cohesion: 0.22
Nodes (9): Collection, collection_gems table, collections table, Collection (named gem list), Gem (place concept), Review (worth the drive / okay / skip), Take me there (maps deep links), Glossary: Collection (+1 more)

### Community 2 - "DaVinci Macro Builder and Geometry"
Cohesion: 0.06
Nodes (20): _LuaMath, Geometry, build(), check(), corner_exprs(), evaluate(), hidden_exprs(), lua_str() (+12 more)

### Community 1 - "Standalone HUD Prototype"
Cohesion: 0.08
Nodes (63): angDiff(), bandQuads(), buildSampleTrack(), camera(), chaikin(), clamp(), classifyTurn(), clipSeg() (+55 more)

### Community 16 - "Track Sampling Helpers"
Cohesion: 0.26
Nodes (12): clamp(), drawPath(), P(), annotateStreets(), cropTrack(), vAt(), headingAt(), lowerBound() (+4 more)

### Community 17 - "DCTL C Harness"
Cohesion: 0.18
Nodes (3): make_float2(), make_float3(), _tex2D()

### Community 21 - "Browser Blob Storage"
Cohesion: 0.36
Nodes (7): getBlob(), loadTrack(), useTrack(), useVideoUrl(), muxPlaybackUrl(), CITY_REF, cache

### Community 4 - "Dependencies and App Shell"
Cohesion: 0.06
Nodes (39): RootLayout(), ClientGate(), Nav(), dependencies, hls.js@^1.7.5, maplibre-gl@^6.22.0, mux-embed@^5.19.0, next@^16.5.1 (+31 more)

### Community 13 - "TypeScript Config"
Cohesion: 0.11
Nodes (18): compilerOptions, allowJs, esModuleInterop, incremental, isolatedModules, jsx, lib, module (+10 more)

### Community 20 - "Drive Tables and Indexes"
Cohesion: 0.28
Nodes (9): comments_drive_idx, drives_gem_idx, drives_recent_idx, drives_user_idx, likes_drive_idx, public.comments, public.drive_scores, public.drives (+1 more)

### Community 22 - "Supabase Test Stubs"
Cohesion: 0.29
Nodes (3): auth.users, storage.buckets, storage.objects

### Community 23 - "Security Test Helpers"
Cohesion: 0.33
Nodes (3): Plate and face blurring, Drive status database trigger, Processing worker

### Community 9 - "Schema and Security Rules"
Cohesion: 0.14
Nodes (25): drives_guard, follows_followee_idx, gems_guard, gems_location_idx, gems_search_idx, moments_drive_idx, profiles_guard, public.collection_gems (+17 more)

### Community 18 - "HUD Preview Screenshot"
Cohesion: 0.33
Nodes (9): Speedometer Arc Gauge, Route Minimap with Compass, ETA / Destination Panel, Speed Limit Sign (50), AR Route Chevrons, Turn-by-Turn Instruction Banner, Location / GPS Timestamp Panel, Rendered 3D Road Scene (+1 more)

### Community 25 - "Keystone Correction Figure"
Cohesion: 1.00
Nodes (3): Converging Verticals (Keystone Distortion from 22 deg Upward Tilt), Vertical Line Corrector, Before/After Vertical Correction Comparison

### Community 5 - "HUD Prototype UI Docs"
Cohesion: 0.07
Nodes (30): Overlay layer toggles (arrows, banner, speed, info, trip, minimap), Dash Cam HUD page (index.html), Record WebM button, Source controls (sample, video, GPX, offset), #view canvas (1280x720), tools/build_macro.py (generates .setting), dctl_harness.c (CPU harness for DCTL), VerticalLineCorrector.dctl (Color page, Studio, GPU) (+22 more)

## Knowledge Gaps
- **16 isolated node(s):** `#view canvas (1280x720)`, `Heading-up minimap`, `Sample drive (generated 3.2 km route)`, `ETA / Destination Panel`, `Location / GPS Timestamp Panel` (+11 more)
  These have ≤1 connection - possible missing edges or undocumented components. (Counts symbols only; 181 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **4 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `Mux Video hosting integration` connect `Mux Server Routes` to `Security Test Helpers`, `Post Drive Flow`, `Plan Concepts and Glossary`?**
  _High betweenness centrality (0.094) - this node is a cross-community bridge._
- **Are the 2 inferred relationships involving `useDB()` (e.g. with `getDB()` and `subscribe()`) actually correct?**
  _`useDB()` has 2 INFERRED edges - model-reasoned connections that need verification._
- **What connects `#view canvas (1280x720)`, `Heading-up minimap`, `Sample drive (generated 3.2 km route)` to the rest of the system?**
  _16 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `Mux Server Routes` be split into smaller, more focused modules?**
  _Cohesion score 0.09225589225589226 - nodes in this community are weakly interconnected._
- **Why does `Processing worker` connect `Security Test Helpers` to `Mux Server Routes`?**
  _High betweenness centrality (0.086) - this node is a cross-community bridge._
- **Should `Seed Data and Store` be split into smaller, more focused modules?**
  _Cohesion score 0.1225296442687747 - nodes in this community are weakly interconnected._
- **Why does `Plate and face blurring` connect `Security Test Helpers` to `HUD Prototype UI Docs`?**
  _High betweenness centrality (0.070) - this node is a cross-community bridge._