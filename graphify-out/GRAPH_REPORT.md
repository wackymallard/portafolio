# Graph Report - portafolio  (2026-12-12)

## Corpus Check
- Corpus is ~44,962 words - fits in a single context window. You may not need a graph.

## Summary
- 668 nodes · 1711 edges · 32 communities (28 shown, 4 thin omitted)
- Extraction: 98% EXTRACTED · 2% INFERRED · 0% AMBIGUOUS · INFERRED: 31 edges (avg confidence: 0.86)
- Token cost: 355,922 input · 0 output

## Community Hubs (Navigation)
- Gem Drive Pages and Components
- Standalone HUD Prototype
- DaVinci Macro Builder and Geometry
- Dependencies and App Shell
- Mux Server Routes
- Database Schema
- Geo Math and GPX
- HUD Renderer
- Sample City Streets
- Thumbnails and Drive Types
- Seed Data and Store
- TypeScript Config
- Post Drive Flow
- City Map Component
- Track Sampling Helpers
- Browser Blob Storage
- DCTL C Harness
- HUD Player
- HUD Prototype UI Docs
- Plan Phases and HUD Design
- HUD Preview Screenshot
- Backend Stack Plan
- DaVinci Corrector Docs
- Core Product Concepts
- Mux Browser Upload
- Video Privacy Pipeline
- Player Control Handle
- Keystone Correction Figure
- Sample City Docs

## God Nodes (most connected - your core abstractions)
1. `DrivePage()` - 32 edges
2. `HudRenderer` - 28 edges
3. `useDB()` - 26 edges
4. `GemPage()` - 24 edges
5. `PostPage()` - 21 edges
6. `DriveCard()` - 20 edges
7. `react` - 19 edges
8. `commit()` - 19 edges
9. `categoryInfo()` - 17 edges
10. `gemById()` - 16 edges

## Surprising Connections (you probably didn't know these)
- `lib/hud/render.ts (HUD and road scene canvas drawing)` --semantically_similar_to--> `Dash Cam HUD`  [INFERRED] [semantically similar]
  gem-drive/README.md → dashcam-hud/README.md
- `Keystone correction via level virtual shift-lens camera (homography)` --semantically_similar_to--> `Perspective road chevrons (pinhole camera projection)`  [INFERRED] [semantically similar]
  davinci-vertical-corrector/README.md → dashcam-hud/README.md
- `lib/hud/track.ts (track model, GPX, turn detection, trimming)` --semantically_similar_to--> `GPX import with turn detection`  [INFERRED] [semantically similar]
  gem-drive/README.md → dashcam-hud/README.md
- `Gem Drive (web prototype)` --implements--> `Gem Drive Product Plan`  [EXTRACTED]
  gem-drive/README.md → dashcam-hud/PLAN.md
- `Mux Video + Mux Data integration (signed playback, privacy cut)` --implements--> `Mux / Cloudflare Stream video hosting`  [INFERRED]
  gem-drive/README.md → dashcam-hud/PLAN.md

## Import Cycles
- None detected.

## Hyperedges (group relationships)
- **Video privacy pipeline (route-start hiding, blur, Mux clip, status gate)** — dashcam_hud_plan_video_pipeline, dashcam_hud_plan_hide_route_start, dashcam_hud_plan_privacy_blur, gem_drive_readme_mux_server_ts, gem_drive_readme_drive_status_trigger, dashcam_hud_plan_processing_worker [INFERRED 0.85]
- **Geometry reference and its checked ports** — davinci_vertical_corrector_readme_reference_py, davinci_vertical_corrector_readme_dctl_version, davinci_vertical_corrector_readme_fusion_macro, davinci_vertical_corrector_readme_build_macro, davinci_vertical_corrector_readme_dctl_harness, davinci_vertical_corrector_readme_render_demo [EXTRACTED 1.00]
- **Gem Drive core domain concepts** — dashcam_hud_plan_gem, dashcam_hud_plan_drive, dashcam_hud_plan_scout, dashcam_hud_plan_review, dashcam_hud_plan_moment, dashcam_hud_plan_collection [EXTRACTED 1.00]
- **Navigation guidance flow (instruction, ETA, AR chevrons, minimap)** — dashcam_hud_docs_preview_turn_instruction_banner, dashcam_hud_docs_preview_eta_panel, dashcam_hud_docs_preview_ar_route_chevrons, dashcam_hud_docs_preview_minimap [INFERRED 0.85]

## Communities (32 total, 4 thin omitted)

### Community 0 - "Gem Drive Pages and Components"
Cohesion: 0.07
Nodes (93): nextConfig, AdminPage(), describe(), CollectionPage(), DrivePage(), GemPage(), MapPage(), FeedPage() (+85 more)

### Community 1 - "Standalone HUD Prototype"
Cohesion: 0.08
Nodes (63): angDiff(), bandQuads(), buildSampleTrack(), camera(), canvas, chaikin(), CHEVRON, clamp() (+55 more)

### Community 2 - "DaVinci Macro Builder and Geometry"
Cohesion: 0.06
Nodes (20): build(), check(), corner_exprs(), evaluate(), hidden_exprs(), lua_str(), _LuaMath, source_to_level_expr() (+12 more)

### Community 3 - "Dependencies and App Shell"
Cohesion: 0.06
Nodes (39): dependencies, hls.js@^1.7.5, maplibre-gl@^6.22.0, mux-embed@^5.19.0, next@^16.5.1, react@^19.3.1, react-dom@^19.3.1, devDependencies (+31 more)

### Community 4 - "Mux Server Routes"
Cohesion: 0.12
Nodes (26): dynamic, GET(), dynamic, GET(), POST(), errorResponse(), POST(), Asset (+18 more)

### Community 5 - "Database Schema"
Cohesion: 0.11
Nodes (33): comments_drive_idx, drives_gem_idx, drives_guard, drives_recent_idx, drives_user_idx, follows_followee_idx, gems_guard, gems_location_idx (+25 more)

### Community 6 - "Geo Math and GPX"
Cohesion: 0.10
Nodes (28): loadGpx(), angDiff(), D2R, hash(), LatLon, llToXY(), R_EARTH, XY (+20 more)

### Community 7 - "HUD Renderer"
Cohesion: 0.22
Nodes (6): fmtClock(), fmtDist(), HudRenderer, lateral(), Track, TrackState

### Community 8 - "Sample City Streets"
Cohesion: 0.14
Nodes (20): ADJ, avenueLimit(), AVENUES, BLOCK, BLVD, buildEdges(), CITY_CENTER, cityStreetAt() (+12 more)

### Community 9 - "Thumbnails and Drive Types"
Cohesion: 0.11
Nodes (18): cache, Drive, ALL_LAYERS, Cam, CHEVRON, clipSeg(), fmtDur(), HAZE (+10 more)

### Community 10 - "Seed Data and Store"
Cohesion: 0.11
Nodes (19): EdgeSpot, nodeId(), buildSeed(), COMMENTS, CommentSeed, DB_VERSION, DRIVES, DriveSeed (+11 more)

### Community 11 - "TypeScript Config"
Cohesion: 0.11
Nodes (18): compilerOptions, allowJs, esModuleInterop, incremental, isolatedModules, jsx, lib, module (+10 more)

### Community 12 - "Post Drive Flow"
Cohesion: 0.17
Nodes (14): MUX_STAGE, PostPage(), useSample(), randomSampleTrack(), Step, STEP_NAMES, CITY_NAME, EDGES (+6 more)

### Community 13 - "City Map Component"
Cohesion: 0.15
Nodes (12): city, fitView(), emptyFC, MapRoute, Props, STYLE, cityBounds(), cityGeoJSON() (+4 more)

### Community 14 - "Track Sampling Helpers"
Cohesion: 0.30
Nodes (12): renderSampleFrame(), clamp(), drawPath(), P(), cropTrack(), vAt(), headingAt(), lowerBound() (+4 more)

### Community 15 - "Browser Blob Storage"
Cohesion: 0.24
Nodes (8): CITY_REF, getBlob(), putBlob(), cache, useVideoUrl(), xyToLL(), trackToGpx(), muxPlaybackUrl()

### Community 16 - "DCTL C Harness"
Cohesion: 0.18
Nodes (3): make_float2(), make_float3(), _tex2D()

### Community 17 - "HUD Player"
Cohesion: 0.25
Nodes (8): makeThumbnail(), HudPlayer, NO_LAYERS, Props, Layers, durationOf(), endT(), startT()

### Community 18 - "HUD Prototype UI Docs"
Cohesion: 0.20
Nodes (9): Overlay layer toggles (arrows, banner, speed, info, trip, minimap), Dash Cam HUD page (index.html), Record WebM button, Source controls (sample, video, GPX, offset), #view canvas (1280x720), GPS offset alignment, Horizon setting, Perspective road chevrons (pinhole camera projection) (+1 more)

### Community 19 - "Plan Phases and HUD Design"
Cohesion: 0.24
Nodes (8): Build phases 0-4 (groundwork, watch, post, talk, grow), Dash Cam HUD, GPX import with turn detection, Heading-up minimap, Sample drive (generated 3.2 km route), HudPlayer component, lib/hud/render.ts (HUD and road scene canvas drawing), lib/hud/track.ts (track model, GPX, turn detection, trimming)

### Community 20 - "HUD Preview Screenshot"
Cohesion: 0.33
Nodes (9): Dashcam HUD Preview Screenshot, AR Route Chevrons, ETA / Destination Panel, Location / GPS Timestamp Panel, Route Minimap with Compass, Rendered 3D Road Scene, Speed Limit Sign (50), Speedometer Arc Gauge (+1 more)

### Community 21 - "Backend Stack Plan"
Cohesion: 0.28
Nodes (8): Main data tables (users, gems, drives, reviews, moments, ...), OpenStreetMap Nominatim / Overpass place data, Video Processing Worker (Python, ffmpeg, OpenCV, YOLO), Recommended Stack (Next.js, Supabase, Mux, MapLibre), Supabase (Postgres + Auth + Storage + PostGIS), supabase/migrations/0001_init.sql (Postgres + PostGIS schema, RLS), supabase/tests (local_stubs.sql, rls.sql security checks), lib/data/store.ts (browser store)

### Community 22 - "DaVinci Corrector Docs"
Cohesion: 0.28
Nodes (9): tools/build_macro.py (generates .setting), Controls (Vertical Tilt, Lens FOV, Auto Fill, Guide Grid, ...), dctl_harness.c (CPU harness for DCTL), VerticalLineCorrector.dctl (Color page, Studio, GPU), VerticalLineCorrector.setting (Fusion macro, Corner Positioner), tools/reference.py (geometry reference), tools/render_demo.py (demo render + verticality check), tools/test_reference.py (geometry unit tests) (+1 more)

### Community 23 - "Core Product Concepts"
Cohesion: 0.25
Nodes (8): Collection (named gem list), Drive (video post + GPS track), Gem (place concept), Gem Drive Product Plan, Moment (time-pinned comment), Review (worth the drive / okay / skip), Scout (posting user), Take me there (maps deep links)

### Community 24 - "Mux Browser Upload"
Cohesion: 0.32
Nodes (6): MuxProgress, MuxStage, MuxVideo, put(), sleep(), uploadToMux()

### Community 25 - "Video Privacy Pipeline"
Cohesion: 0.38
Nodes (6): Mux / Cloudflare Stream video hosting, Plate and face blurring, Video Pipeline (upload, trim, blur, stream, save track), Gem Drive (web prototype), Mux Video + Mux Data integration (signed playback, privacy cut), lib/mux/server.ts (Mux API, upload-trim-ready, signed links)

### Community 27 - "Keystone Correction Figure"
Cohesion: 1.00
Nodes (3): Before/After Vertical Correction Comparison, Converging Verticals (Keystone Distortion from 22 deg Upward Tilt), Vertical Line Corrector

### Community 28 - "Sample City Docs"
Cohesion: 0.67
Nodes (3): lib/city/city.ts (Mallard Bay sample city), CityMap component (MapLibre), Mallard Bay (fictional sample city)

## Knowledge Gaps
- **17 isolated node(s):** `Scout (posting user)`, `Review (worth the drive / okay / skip)`, `Moment (time-pinned comment)`, `Collection (named gem list)`, `Take me there (maps deep links)` (+12 more)
  These have ≤1 connection - possible missing edges or undocumented components. (Counts symbols only; 179 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **4 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `react` connect `Gem Drive Pages and Components` to `Dependencies and App Shell`, `Thumbnails and Drive Types`, `Post Drive Flow`, `City Map Component`, `Browser Blob Storage`, `HUD Player`?**
  _High betweenness centrality (0.037) - this node is a cross-community bridge._
- **Are the 2 inferred relationships involving `useDB()` (e.g. with `getDB()` and `subscribe()`) actually correct?**
  _`useDB()` has 2 INFERRED edges - model-reasoned connections that need verification._
- **What connects `Scout (posting user)`, `Review (worth the drive / okay / skip)`, `Moment (time-pinned comment)` to the rest of the system?**
  _17 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `Gem Drive Pages and Components` be split into smaller, more focused modules?**
  _Cohesion score 0.07157273715261606 - nodes in this community are weakly interconnected._
- **Why does `next` connect `Gem Drive Pages and Components` to `Dependencies and App Shell`, `Post Drive Flow`?**
  _High betweenness centrality (0.030) - this node is a cross-community bridge._
- **Should `Standalone HUD Prototype` be split into smaller, more focused modules?**
  _Cohesion score 0.07552447552447553 - nodes in this community are weakly interconnected._
- **Why does `HudRenderer` connect `HUD Renderer` to `HUD Player`, `Post Drive Flow`, `Thumbnails and Drive Types`, `Track Sampling Helpers`?**
  _High betweenness centrality (0.022) - this node is a cross-community bridge._