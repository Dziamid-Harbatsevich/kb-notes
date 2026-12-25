---
title: "Case Study: Video Streaming & Media Pipeline (HLS & CDN)"
description: "Designing a video platform (like YouTube, Vimeo, or an e-learning portal) centers on decoupling massive binary uploads from application servers, DAG-based distr"
tags: ["architecture", "system-design"]
verifiedVersion: "n/a"
status: "verified"
lastUpdated: "2026-12-21"
---

# Case Study: Video Streaming & Media Pipeline (HLS & CDN)

Designing a video platform (like YouTube, Vimeo, or an e-learning portal) centers on **decoupling massive binary uploads from application servers**, **DAG-based distributed transcoding**, and **Adaptive Bitrate Streaming (ABR)** over global CDNs.

---

## Requirements & Capacity Estimation

* **Functional:** Upload raw video files (up to `10 GB`), transcode into multiple resolutions/codecs (`4K`, `1080p`, `720p`, `480p`), and stream smoothly across varying mobile and desktop network speeds.
* **Scale:** `10M` DAU; `500K` video uploads/day; `50M` video views/day (`100:1` read/write ratio).
* **Bandwidth:** Average video stream at `3 Mbps` (`375 KB/s`) with `500k` concurrent viewers \(\implies 500\,000 \times 3\text{ Mbps} = \mathbf{1.5\text{ Tbps}}\) egress bandwidth (must be served 95%+ from Edge CDNs).

---

## End-to-End Upload, Transcoding & Streaming Pipeline

```text
[ Creator Client ] ──(1. Request Upload URL)──► [ Upload API Service ]
       │                                                │ (Returns S3 Presigned URLs)
       └──(2. Direct Multipart Upload)──► [ Raw Object Storage (S3) ]
                                                        │ (S3 Event -> Kafka)
                                                        ▼
                                          [ Transcoding DAG Orchestrator ]
                                            ├─► Worker: 1080p H.264 / AV1 chunks
                                            ├─► Worker: 720p / 480p chunks
                                            └─► Worker: Audio track + Thumbnails
                                                        │
                                                        ▼
[ Viewer Player ] ◄──(HTTPS Chunked HLS)── [ Global Edge CDN ] ◄── [ Processed S3 Bucket ]
```

---

## Deep-Dive Architectural Decisions

### 1. Direct Multipart Presigned Uploads (Bypassing API Servers)
* **Anti-Pattern:** Routing a `5 GB` video upload through your PHP/Go/Node.js API server saturates worker memory, network interfaces, and reverse-proxy timeouts.
* **Solution:**
  1. Client splits the file into `10–50 MB` chunks and requests **S3 Presigned URLs** from the API server.
  2. Client uploads chunks **directly to S3 in parallel** (`Multipart Upload`), resuming only failed chunks if mobile connectivity drops.
  3. Once all parts finish, S3 emits an `ObjectCreated` event into Kafka to trigger transcoding.

### 2. Parallel GOP Splitting & DAG Transcoding
* Transcoding a 2-hour 4K video sequentially on one machine takes hours.
* **Solution:** Split the raw video at **Keyframe / GOP (Group of Pictures)** boundaries into independent 5–10 second segments, fan them out across a pool of stateless `FFmpeg` worker containers, and assemble the final manifests once all parallel tasks complete.

### 3. Adaptive Bitrate Streaming (HLS / MPEG-DASH)
* Videos are never downloaded as a single monolithic `.mp4` file. Instead, each resolution (`1080p`, `720p`, `480p`) is sliced into small **2–6 second `.ts` or `.m4s` segments** indexed by a master **`.m3u8` (HLS)** or **`.mpd` (DASH)** manifest.
* **Dynamic Quality Switching:** The client video player measures real-time download throughput for each 4-second segment. If bandwidth drops while entering a subway, the player seamlessly requests the next segment from the `480p` playlist without buffering stalls.

### 4. Multi-CDN & Edge Caching Strategy
* Because small video segments are **immutable** once transcoded, they are cached at CDN edge PoPs with `Cache-Control: public, max-age=31536000, immutable`.
* Popular videos (top 5% viral content) are pushed proactively to Edge CDN caches; long-tail niche videos are pulled lazily from Origin S3 on cache miss (*Origin Shield*).
