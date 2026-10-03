"""Package the validated local workbench without caches or runtime installs."""

from datetime import datetime, timezone
import hashlib
import json
from pathlib import Path
import re
import tempfile
import zipfile


root = Path(__file__).resolve().parent
qa = root / "qa/rebuild"
audit = root / "qa/ux-audit-2026-10-02"


def sha256(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def read_report(name, *, completed=True):
    report = json.loads((qa / name).read_text())
    assert not report["errors"], f"{name} contains errors"
    if completed:
        assert report["completed"], f"{name} did not complete"
    assert not report.get("failure"), f"{name} contains a failure"
    return report


node = (qa / "node-validation.txt").read_text()
node_count = re.search(r"\btests (\d+)", node)
node_pass = re.search(r"\bpass (\d+)", node)
assert node_count and node_pass and re.search(r"\bfail 0(?:\n|$)", node), \
    "Node checks must pass before packaging"
assert int(node_count.group(1)) == int(node_pass.group(1)) >= 234, \
    "The complete integrated Node suite must pass"

browser_names = {
    "core": "browser-validation-v2.json",
    "extension": "browser-extension-validation.json",
    "recess": "browser-recess-validation.json",
    "visibility": "browser-visibility-validation.json",
    "support": "browser-support-validation.json",
    "support_view": "browser-support-view-validation.json",
    "integrated_editing": "browser-integrated-support-validation.json",
    "integrated_view": "browser-integrated-support-view-validation.json",
}
browser = {key: read_report(name) for key, name in browser_names.items()}
for key, report in browser.items():
    assert report["checks"] and all(item["status"] == "passed" for item in report["checks"]), \
        f"{key} browser checks must all pass"

guided = read_report("browser-guided-workflow-footprint-validation.json")
assert len(guided["fixtures"]) >= 9
assert all(item["completed"] and not item["errors"] and not item.get("failure")
           and item["checks"] and all(check["status"] == "passed" for check in item["checks"])
           for item in guided["fixtures"]), "Every guided browser fixture must pass"
acceptance = {}
for kind in ["ux", "copy"]:
    folder = root / f"qa/footprint-{kind}-acceptance"
    report = json.loads((folder / "acceptance.json").read_text())
    assert report["completed"] and not report["errors"]
    assert report["acceptedDesktop"] and report["acceptedMobile"], \
        f"Independent {kind} acceptance must pass on desktop and mobile"
    assert not report.get("unresolvedMaterialFindings"), \
        f"Independent {kind} review has unresolved material findings"
    assert all(not item.get("material", True) or item.get("status") == "resolved"
               for item in report["findings"]), f"Every material {kind} finding must be resolved"
    acceptance[kind] = report

regression_run = json.loads((qa / "browser-regression-run.json").read_text())
assert regression_run["completed"] and not regression_run.get("errors") and len(regression_run["results"]) == 8
assert {item["name"] for item in regression_run["results"]} == {
    "browser-v2-check", "browser-extension-check", "browser-recess-check",
    "browser-visibility-check", "browser-support-check", "browser-support-view-check",
    "browser-integrated-support-check", "browser-integrated-support-view-check",
}
assert all(item["exitCode"] == 0 for item in regression_run["results"]), \
    "All eight final browser regression processes must pass"
preview = None
if (qa / "integrated-preview-validation.json").is_file():
    preview = read_report("integrated-preview-validation.json")
    assert not preview["pageErrors"] and preview["physicalSaveUnchangedByDisplay"]
    assert preview["stockFitComplete"] and preview["unassignedPieces"] == 0
    assert preview["structuralApproval"] is False and preview["visibleRoofSupports"] > 0
guided_preview = read_report("guided-preview-validation.json")
assert guided_preview["previewPhysicalSaveAndQuantitiesUnchanged"]
assert guided_preview["originalNamedStudyRetained"] and guided_preview["stockFitComplete"]
assert guided_preview["unassignedPieces"] == 0 and guided_preview["structuralApproval"] is False
assert guided_preview["draftStatus"] == "saved" and not guided_preview["pageErrors"]

footprint_browser = read_report("browser-footprint-validation.json")
assert len(footprint_browser["fixtures"]) >= 4
assert all(item["completed"] and not item["errors"] and not item.get("failure")
           and item["checks"] and all(check["status"] == "passed" for check in item["checks"])
           for item in footprint_browser["fixtures"]), "Every custom-footprint browser fixture must pass"
assert sum(len(item["checks"]) for item in footprint_browser["fixtures"]) >= 23
editor_smoke = read_report("footprint-editor-smoke.json")
assert len(editor_smoke["checks"]) >= 15
acceptance_fixes = read_report("footprint-acceptance-fixes-smoke.json")
assert len(acceptance_fixes["checks"]) == 4
shrink_recovery = read_report("footprint-shrink-recovery-smoke.json")
assert len(shrink_recovery["checks"]) >= 2
mobile_wall_handle = read_report("browser-wall-handle-size-validation.json")
assert len(mobile_wall_handle["checks"]) == 3 and not mobile_wall_handle["pageErrors"]
visible_3d_action = read_report("footprint-new-3d-action-validation.json")
assert len(visible_3d_action["fixtures"]) == 1
assert all(item["completed"] and not item["errors"] and not item.get("failure")
           and item["checks"] and all(check["status"] == "passed" for check in item["checks"])
           for item in visible_3d_action["fixtures"])
footprint_intersections = read_report("footprint-intersection-validation.json")
assert len(footprint_intersections["fixtures"]) == 24
assert footprint_intersections["summary"]["skippedPairs"] == 0
assert footprint_intersections["summary"]["collisions"] == 0
assert all(not item["collisions"] and item["skippedPairs"] == 0
           and item["structuralApproval"] is False for item in footprint_intersections["fixtures"])
footprint_viewer = read_report("viewer-custom-footprint-evidence.json")
assert len(footprint_viewer["checks"]) == 16 and len(footprint_viewer["gestures"]) == 8
footprint_preview = read_report("footprint-preview-validation.json")
assert footprint_preview["previewPhysicalSaveAndQuantitiesUnchanged"]
assert footprint_preview["originalNamedStudyRetained"] and footprint_preview["stockFitComplete"]
assert footprint_preview["unassignedPieces"] == 0 and footprint_preview["structuralApproval"] is False
assert footprint_preview["draftStatus"] == "saved" and not footprint_preview["pageErrors"]

integrated_runs = next(item["runs"] for item in browser["integrated_editing"]["checks"] if "runs" in item)
assert len(integrated_runs) == 8 and {item["roof"] for item in integrated_runs} == {"gable", "shed", "flat", "hip"}, \
    "All eight integrated editing cycles across four roof types must pass"

geometry = read_report("recess-geometry-evidence.json")
viewer = read_report("viewer-recess-evidence.json")
schema = read_report("schema-validation.json")
assert any(item.get("path") == "qa/rebuild/design-integrated-support.json" and item["status"] == "passed"
           for item in schema["checks"]), "The actual integrated design export must pass schema validation"
assert all(any(item.get("path") == f"qa/rebuild/{name}" and item["status"] == "passed"
               for item in schema["checks"])
           for name in ["guided-courtyard-house.json", "guided-phone-house.json"]), \
    "Both actual guided design exports must pass schema validation"
assert all(any(item.get("path") == f"qa/rebuild/{name}" and item["status"] == "passed"
               for item in schema["checks"])
           for name in ["footprint-desktop-house.json", "footprint-mobile-house.json",
                        "footprint-handover-house.json"]), "Actual custom design exports must pass schema validation"
support_geometry = read_report("viewer-support-geometry-evidence.json", completed=False)
assert support_geometry["scenarioCount"] == len(support_geometry["scenarios"]) == 48
integrated_geometry = read_report("viewer-integrated-support-evidence.json")
assert integrated_geometry["scenarioCount"] == len(integrated_geometry["scenarios"]) == 80
assert all(item["valid"] for item in support_geometry["scenarios"] + integrated_geometry["scenarios"])
section = read_report("viewer-section-evidence.json", completed=False)
assert not section["errorCount"]

integrity = json.loads((qa / "core-data-integrity.json").read_text())
assert integrity["all_unchanged"] and len(integrity["records"]) == 9
for record in integrity["records"]:
    assert record["unchanged"] and sha256(root / record["path"]) == record["sha256"], \
        f"Core source data changed: {record['path']}"

foundation = (qa / "foundation-validation.txt").read_text()
foundation_count = re.search(r"Ran (\d+) tests", foundation)
assert foundation_count and int(foundation_count.group(1)) == 7 and re.search(r"(?:^|\n)OK(?:\n|$)", foundation)
assert "audit passed" in (qa / "joints-validation.txt").read_text()

source_pdfs = sorted((root / "sources").glob("*.pdf"))
assert len(source_pdfs) == 5, "All five complete source PDFs must be retained"
guided_images = sorted(audit.glob("guided-*.png"))
assert len(guided_images) == 19, "The independent audit must retain all nineteen guided screenshots"
audit_validation = json.loads((audit / "pdf-validation.json").read_text())
audit_delivery = json.loads((audit / "library-delivery.json").read_text())
assert audit_validation["pages"] == 27 and audit_validation["screenshotPages"] == len(guided_images)
assert audit_validation["allRankedFindingsAndWorkflowPresent"]
assert audit_delivery["status"] == "succeeded" and audit_delivery["library_file_id"]

browser_counts = {key: len(report["checks"]) for key, report in browser.items()}
integrated_view = browser["integrated_view"]
physical_stats = {
    "integrated_support_scenarios": integrated_geometry["scenarioCount"],
    "integrated_section_caps": integrated_geometry["capChecks"],
    "integrated_visibility_checks": integrated_geometry["viewChecks"],
    "integrated_roof_contact_samples": integrated_geometry["roofContactSamples"],
    "integrated_roof_transition_samples": integrated_geometry["roofTransitionSamples"],
    "integrated_positive_volume_intersection_checks": sum(item["checkedIntersections"] for item in integrated_geometry["scenarios"]),
    "integrated_nonconvex_pairs_skipped": sum(item["nonconvexPairsSkipped"] for item in integrated_geometry["scenarios"]),
    "legacy_support_scenarios": support_geometry["scenarioCount"],
    "legacy_support_section_caps": support_geometry["capChecks"],
    "legacy_support_visibility_checks": support_geometry["viewChecks"],
    "source_joint_section_caps": section["checked"],
    "recess_viewer_cases": len(viewer["results"]),
}
assert physical_stats["integrated_nonconvex_pairs_skipped"] == 0
physical_browser_stats = {
    "integrated_cases": len(integrated_view["checks"]),
    "integrated_nearest_picking_rays": integrated_view["raySamples"],
    "integrated_mouse_picks": integrated_view["mousePicks"],
    "integrated_section_cap_rays": integrated_view["capRays"],
    "integrated_roof_contact_samples": integrated_view["roofContactSamples"],
    "legacy_support_nearest_picking_rays": sum(item.get("raySamples", 0) for item in browser["support_view"]["checks"]),
    "legacy_support_mouse_picks": sum(item.get("mousePicks", 0) for item in browser["support_view"]["checks"]),
    "legacy_support_section_cap_rays": sum(item.get("sectionCapRays", 0) for item in browser["support_view"]["checks"]),
}

evidence_names = list(browser_names.values()) + [
    "node-validation.txt", "foundation-validation.txt", "joints-validation.txt",
    "schema-validation.json", "core-data-integrity.json", "recess-geometry-evidence.json",
    "viewer-recess-evidence.json", "viewer-support-geometry-evidence.json",
    "viewer-integrated-support-evidence.json", "viewer-section-evidence.json",
    "browser-regression-run.json", "browser-guided-workflow-footprint-validation.json", "guided-preview-validation.json",
    "browser-footprint-validation.json", "footprint-editor-smoke.json",
    "footprint-acceptance-fixes-smoke.json", "footprint-new-3d-action-validation.json",
    "footprint-shrink-recovery-smoke.json",
    "browser-wall-handle-size-validation.json",
    "footprint-intersection-validation.json", "viewer-custom-footprint-evidence.json", "footprint-preview-validation.json",
]
if preview is not None:
    evidence_names.append("integrated-preview-validation.json")
release = {
    "release": "sterling-house-study-v2.7",
    "verified_date": datetime.now(timezone.utc).date().isoformat(),
    "local_url": "http://127.0.0.1:4173",
    "node_test_groups": int(node_count.group(1)), "node_failures": 0,
    "foundation_python_groups": int(foundation_count.group(1)), "joint_schema_audit": "passed",
    "actual_export_schema": "passed including actual custom desktop/mobile/handover exports, legacy imports and strict metadata",
    "core_data_files_unchanged": len(integrity["records"]),
    "browser_check_groups": browser_counts,
    "integrated_browser_checks": sum(browser_counts.values()),
    "guided_browser_fixtures": len(guided["fixtures"]),
    "guided_browser_checks": sum(len(item["checks"]) for item in guided["fixtures"]),
    "guided_workflow": {
        "steps": ["House brief", "Shape", "Layout", "Supports", "Review and reuse"],
        "combined_dimension_support_search": True,
        "max_dimension_states": 6, "max_physical_evaluations_including_baseline": 24,
        "final_post_support_quantities": True,
        "spatial_preview_physical_design_unchanged": True,
        "apply_dimensions_and_supports_one_undo": True,
        "hard_minimum_fixed_axes_zero_flexibility_enforced": True,
        "exact_and_existing_support_alternatives": True,
        "draft_recovery_named_variants": True,
        "advanced_controls_retained": True,
        "portable_format": "sterling-shell-v2 with optional strict intent/design metadata",
        "independent_acceptance": acceptance,
    },
    "integrated_editing_cycles": len(integrated_runs),
    "final_browser_regression_processes": len(regression_run["results"]),
    "integrated_handover_preview": preview,
    "guided_handover_preview": guided_preview,
    "editable_footprint": {
        "overall_length_width": True, "individual_wall_length_position": True,
        "push_pull_distance": True, "plan_and_3d_wall_handles": True,
        "orthogonal_L_and_stepped_outlines": True, "stable_wall_ids": True,
        "actual_wall_floor_roof_support_quantity_domains": True,
        "existing_insets_balconies_loads_reservations_retained": True,
        "explicit_support_conflict_recovery_one_undo": True,
        "null_legacy_recipe_preserved": True,
        "browser_fixtures": len(footprint_browser["fixtures"]),
        "browser_checks": sum(len(item["checks"]) for item in footprint_browser["fixtures"]),
        "editor_smoke_checks": len(editor_smoke["checks"]),
        "acceptance_fixes_smoke_checks": len(acceptance_fixes["checks"]),
        "visible_3d_action_browser_checks": sum(len(item["checks"]) for item in visible_3d_action["fixtures"]),
        "mobile_wall_handle_size_checks": len(mobile_wall_handle["checks"]),
        "viewer_cases": len(footprint_viewer["checks"]),
        "origin_rebase_gestures": len(footprint_viewer["gestures"]),
        "physical_intersections": footprint_intersections["summary"],
        "collision_proof_scope": footprint_intersections["method"] + ". Finite tested configurations, not structural approval or exhaustive proof.",
        "handover": footprint_preview,
        "independent_acceptance": acceptance,
    },
    "browser_page_and_global_errors": 0,
    "physical_statistics": physical_stats,
    "physical_browser_statistics": physical_browser_stats,
    "collision_proof_scope": integrated_geometry["method"] + " Finite tested configurations; not exhaustive collision or structural proof.",
    "actual_default_efficiency_result": next(item for item in browser["extension"]["checks"] if "reduces actual purchases" in item["name"]),
    "source_joint_revision": "source-clearance-1",
    "source_validation_matrix": "visualizer/SOURCE-VALIDATION.md",
    "span_screening_active_in_visualizer": False,
    "structural_approval": False, "software_blockers": [], "remaining_authorized_work": None,
    "recess_and_balcony_active": True,
    "display_only_visibility_controls": ["Show roof", "Show splines", "Whole building / Only selected slab / Through selected occupied floor"],
    "physical_design_unchanged_by_visibility": True,
    "interior_supports": {
        "editable": ["CLT bearing walls", "generic concept glulam/timber beams and posts", "keep-open zones and optional headroom"],
        "targets": ["actual occupied interstory floor domains", "gable, shed, flat and hip roof surfaces"],
        "active_recess_supported": True,
        "recommendation_patterns": ["central CLT wall", "central beam and posts", "parallel beam/post lines"],
        "comparison_applies_explicitly": True,
        "advanced_support_only_envelope_unchanged": True,
        "guided_combined_envelope_changes_within_brief": True,
        "structural_status": "NOT_EVALUATED", "beam_member_catalog": None,
        "member_sizing": "chosen concept dimensions only; roof beam depth interpreted vertically",
        "manual_target_bay": "chosen assumption",
        "span_roles": ["panel clear span between bearing faces", "required panel cut length between bearing centers", "catalog stock length", "beam clear span between post faces", "roof projected interval and slope-face interval", "segment member lengths and assembly lengths"],
        "load_path": "actual occupied-domain geometric alignment and floating/beam-transfer flags; foundation unsized",
        "unknown_roof_end_bearing": "clear span null; geometric interval remains numeric",
        "explicit_boundaries": ["positive-volume support intersections rejected without invented notches", "ridge/hip and lateral strip connections unmodeled", "unsupported ends, overhangs and balcony capacity unresolved", "roof and floor source applicability and capacities not evaluated"],
    },
    "independent_ux_audit": {
        "report": "qa/ux-audit-2026-10-02/guided-workflow-review.md",
        "captured_baseline": "v2.4",
        "proposal_status": "five-step guide and combined recommendations implemented; independent UX/copy acceptance completed",
        "guided_screenshots": len(guided_images), "separately_delivered_pdf_pages": audit_validation["pages"],
        "library_delivery_record": "qa/ux-audit-2026-10-02/library-delivery.json",
        "library_delivery": audit_delivery,
    },
    "unresolved": ["Source table boundary/bearing applicability", "Engineered beam/post sizes, strengths, transfers, stability, connections and foundations", "Actual plywood product/thickness/grade and zero nominal depth clearance", "Supplier fabrication tolerances and x-inch tool depth", "Plywood stock/splices/hardware", "Inset floor-domain and roof partition connections, balcony exposure/supports, guards, weatherproofing, drainage and safe access", "Austin loads/code applicability", "Openings/capacity effects", "Supplier availability/pricing"],
    "source_zip_exclusions": [".venv", "node_modules", "caches", "historical and failing screenshots", "intermediate source PDF renders including manual-30/32/33.png", "duplicate audit PDF and embedded-image HTML (PDF delivered separately to Library)"],
    "source_pdf_inclusion": f"All {len(source_pdfs)} complete PDF files retained",
    "evidence_sha256": [{"path": str((qa / name).relative_to(root)), "sha256": sha256(qa / name)} for name in evidence_names]
        + [{"path": f"qa/footprint-{kind}-acceptance/acceptance.json", "sha256": sha256(root / f"qa/footprint-{kind}-acceptance/acceptance.json")} for kind in acceptance],
}
(qa / "release-verification.json").write_text(json.dumps(release, indent=2) + "\n")

files = [p for p in root.iterdir() if p.is_file() and p.suffix in {".md", ".py", ".txt", ".json"}]
for directory in ["data", "schemas", "sources"]:
    files.extend(p for p in (root / directory).rglob("*") if p.is_file() and not p.name.startswith("."))
files.extend(p for p in (root / "visualizer").iterdir() if p.is_file() and not p.name.startswith(".")
             and p.name not in {"REBUILD-CONTRACT.md", "COPY-REVIEW.md"})
files.extend(p for p in (root / "visualizer/vendor").iterdir() if p.is_file() and not p.name.startswith("."))

retained_rebuild_pngs = {"physical-laps-exploded.png", "physical-splines-section.png", "footprint-handover-building.png", "footprint-handover-comparison.png", "mobile-selected-wall-handle-size.png"}
files.extend(p for p in qa.iterdir() if p.is_file() and not p.name.startswith(".")
             and p.name != "package-manifest.json" and "failure" not in p.name
             and "diagnostic" not in p.name and ".pending." not in p.name
             and (p.suffix != ".png" or p.name in retained_rebuild_pngs))
for name in ["browser-design.json", "validation.txt", "spec-14.png", "spec-15.png", "spec-16.png", "spec-18.png", "spec-19.png"]:
    files.append(root / "qa" / name)
files.extend(p for p in (root / "qa").iterdir() if p.is_file() and p.suffix == ".txt"
             and p.name not in {"visualizer-tests.txt", "joint-validation.txt", "validation.txt"})
files.extend(guided_images)
for kind in acceptance:
    folder = root / f"qa/footprint-{kind}-acceptance"
    files.extend(p for p in folder.rglob("*")
                 if p.is_file() and p.suffix in {".json", ".md", ".txt"})
    selected = acceptance[kind]["releaseScreenshots"]
    assert 4 <= len(selected) <= 8, "Retain representative desktop/mobile acceptance images"
    for name in selected:
        project_relative = (acceptance[kind].get("releaseScreenshotPathsRelativeTo") in {"project root", "project-root"}
                            or acceptance[kind].get("releaseScreenshotsBase") == "project-root")
        path = root / name if project_relative else folder / name
        assert path.is_file() and path.suffix == ".png" and path.resolve().is_relative_to(folder.resolve())
        files.append(path)
for name in ["guided-workflow-review.md", "guided-design-export.json", "guided-takeoff-visible-text.txt",
             "library-delivery.json", "pdf-validation.json", "render-review.mjs"]:
    files.append(audit / name)
files = sorted(set(files))
assert all(p.is_file() for p in files), "Every selected release file must exist"
assert all(p in files for p in source_pdfs + guided_images)
assert audit / "guided-workflow-review.pdf" not in files and audit / "guided-workflow-review.html" not in files

manifest = {
    "release": release["release"], "hash_algorithm": "sha256",
    "files": [{"path": str(p.relative_to(root)), "bytes": p.stat().st_size, "sha256": sha256(p)} for p in files],
}
manifest_path = qa / "package-manifest.json"
manifest_path.write_text(json.dumps(manifest, indent=2) + "\n")
files.append(manifest_path)
archive = root.parent / "sterling-shell-workbench-v2.zip"
with tempfile.NamedTemporaryFile(prefix="sterling-release-", suffix=".zip", dir=archive.parent, delete=False) as tmp:
    temporary_archive = Path(tmp.name)
try:
    with zipfile.ZipFile(temporary_archive, "w", zipfile.ZIP_DEFLATED, compresslevel=9) as package:
        for path in files:
            package.write(path, Path(root.name) / path.relative_to(root))
    assert temporary_archive.stat().st_size < 20_000_000, "Release ZIP must stay below 20,000,000 bytes"
    with zipfile.ZipFile(temporary_archive) as package:
        assert package.testzip() is None, "Release ZIP CRC validation failed"
        assert len(package.namelist()) == len(files)
        for item in manifest["files"]:
            contents = package.read(str(Path(root.name) / item["path"]))
            assert len(contents) == item["bytes"] and hashlib.sha256(contents).hexdigest() == item["sha256"], \
                f"Release manifest mismatch: {item['path']}"
    temporary_archive.replace(archive)
finally:
    temporary_archive.unlink(missing_ok=True)

print(json.dumps({"zip": str(archive), "bytes": archive.stat().st_size, "file_count": len(files),
                  "crc_and_all_manifest_hashes": "passed", "sha256": sha256(archive)}))
