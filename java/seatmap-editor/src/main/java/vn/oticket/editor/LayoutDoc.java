package vn.oticket.editor;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Set;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;

/**
 * A layout file (database/layouts/*.json) kept as a JSON tree: the editor changes image / stage / sections / tiers
 * and every other field (event, shows, artists, organizer, venue, notes...) is written back untouched.
 */
public final class LayoutDoc {

    static final ObjectMapper JSON = new ObjectMapper();

    final ObjectNode root;
    /** Where the file was loaded from / saved to (null for a new layout). */
    Path file;

    LayoutDoc(ObjectNode root) {
        this.root = root;
        obj(root, "image");
        obj(root, "stage");
        arr(root, "sections");
        arr(root, "tiers");
    }

    static LayoutDoc empty() {
        ObjectNode r = JSON.createObjectNode();
        r.putArray("_huong_dan").add("Tạo bằng OTICKET seatmap editor. Nạp vào database: cd backend && npm run import-layout -- ../database/layouts/<file>.json");
        ObjectNode img = r.putObject("image");
        img.put("file", "");
        img.put("scale", 0.05);
        img.putArray("origin").add(0).add(0);
        img.put("backdrop", true);
        r.putObject("stage").put("height", 1.5).put("lighting", "arena");
        r.putArray("sections");
        r.putArray("tiers");
        return new LayoutDoc(r);
    }

    static LayoutDoc load(Path p) throws IOException {
        JsonNode n = JSON.readTree(Files.readString(p, StandardCharsets.UTF_8));
        if (!(n instanceof ObjectNode o)) throw new IOException("Không phải file layout (cần một đối tượng JSON)");
        LayoutDoc d = new LayoutDoc(o);
        d.file = p;
        return d;
    }

    void save(Path p) throws IOException {
        Files.writeString(p, JsonOut.write(root), StandardCharsets.UTF_8);
        file = p;
    }

    // --- image calibration ---

    ObjectNode image() {
        return (ObjectNode) root.get("image");
    }

    double scale() {
        return image().path("scale").asDouble(0.05);
    }

    double[] origin() {
        JsonNode o = image().path("origin");
        return new double[] {o.path(0).asDouble(0), o.path(1).asDouble(0)};
    }

    void setOrigin(double px, double py) {
        ArrayNode o = image().putArray("origin");
        o.add(Math.round(px)).add(Math.round(py));
    }

    void setScale(double metersPerPixel) {
        image().put("scale", Math.round(metersPerPixel * 100000) / 100000.0);
    }

    /** Pixel -> meters with the current calibration. */
    double[] toMeters(double px, double py) {
        double[] o = origin();
        return SeatFill.pxToM(px, py, scale(), o[0], o[1]);
    }

    /** Meters -> pixel (for drawing seats). */
    double[] toPixels(double x, double y) {
        double[] o = origin();
        return new double[] {x / scale() + o[0], y / scale() + o[1]};
    }

    // --- stage ---

    ObjectNode stage() {
        return (ObjectNode) root.get("stage");
    }

    ArrayNode platforms() {
        return arr(stage(), "platforms");
    }

    ArrayNode features() {
        return arr(stage(), "features");
    }

    // --- sections and tiers ---

    ArrayNode sections() {
        return (ArrayNode) root.get("sections");
    }

    ArrayNode tiers() {
        return (ArrayNode) root.get("tiers");
    }

    List<ObjectNode> sectionList() {
        List<ObjectNode> out = new ArrayList<>();
        for (JsonNode s : sections()) if (s instanceof ObjectNode o) out.add(o);
        return out;
    }

    List<String> tierNames() {
        List<String> out = new ArrayList<>();
        for (JsonNode t : tiers()) out.add(t.path("name").asText());
        return out;
    }

    String tierColor(String name) {
        for (JsonNode t : tiers()) if (t.path("name").asText().equals(name)) return t.path("color").asText("#9E9E9E");
        return "#9E9E9E";
    }

    /** A new section with the editor's defaults; polygon in pixels. */
    ObjectNode addSection(List<double[]> polygonPx) {
        ObjectNode s = JSON.createObjectNode();
        s.put("code", uniqueCode("Z" + (sections().size() + 1)));
        s.put("name", "Khu " + (sections().size() + 1));
        s.put("kind", "seated");
        List<String> tiers = tierNames();
        s.put("tier", tiers.isEmpty() ? "" : tiers.get(0));
        setPolygon(s, polygonPx);
        s.putArray("spacing").add(0.55).add(0.9);
        s.putArray("facing").add(0).add(-1);
        sections().add(s);
        return s;
    }

    static List<double[]> polygon(ObjectNode s) {
        List<double[]> out = new ArrayList<>();
        for (JsonNode p : s.path("polygon")) out.add(new double[] {p.path(0).asDouble(), p.path(1).asDouble()});
        return out;
    }

    static void setPolygon(ObjectNode s, List<double[]> px) {
        ArrayNode a = s.putArray("polygon");
        for (double[] p : px) a.addArray().add(Math.round(p[0])).add(Math.round(p[1]));
    }

    String uniqueCode(String want) {
        Set<String> used = new HashSet<>();
        for (ObjectNode s : sectionList()) used.add(s.path("code").asText());
        if (!used.contains(want)) return want;
        for (int i = 2; ; i++) if (!used.contains(want + "-" + i)) return want + "-" + i;
    }

    /**
     * Seats the importer will create for one section (meters), or an empty list if the section is incomplete.
     * Grid sections ("grid", meters) are supported too, so existing grid layouts preview correctly.
     */
    List<SeatFill.Seat> seatsOf(ObjectNode s) {
        String kind = s.path("kind").asText("seated");
        JsonNode g = s.get("grid");
        if (g != null && g.isObject()) {
            return SeatFill.gridSeats(g.path("rows").asInt(), g.path("cols").asInt(), g.path("x0").asDouble(), g.path("dx").asDouble(),
                    g.path("y0").asDouble(), g.path("dy").asDouble(), g.path("base").asDouble(0), g.path("rise").asDouble(0), kind);
        }
        List<double[]> px = polygon(s);
        if (px.size() < 3) return List.of();
        List<double[]> m = new ArrayList<>(px.size());
        for (double[] p : px) m.add(toMeters(p[0], p[1]));
        JsonNode f = s.path("facing");
        double[] facing = f.isArray() && f.size() == 2 ? new double[] {f.get(0).asDouble(), f.get(1).asDouble()} : new double[] {0, -1};
        JsonNode sp = s.path("spacing");
        return SeatFill.fillPolygon(m, kind, facing, sp.path(0).asDouble(0), sp.path(1).asDouble(0),
                s.path("base").asDouble(0), s.path("rise").asDouble(0));
    }

    /**
     * The same checks "npm run import-layout" makes, plus a few common mistakes, so they show up before importing.
     * Returns human readable problems (empty = ready to import).
     */
    List<String> validate() {
        List<String> out = new ArrayList<>();
        if (image().path("file").asText("").isBlank()) out.add("image.file trống: đường dẫn web của ảnh, ví dụ /images/events/<slug>/so-do.jpg");
        if (scale() <= 0) out.add("image.scale phải lớn hơn 0 (dùng công cụ Tỉ lệ)");
        if (!stage().has("rect")) out.add("Chưa vẽ sân khấu (công cụ Sân khấu)");
        Set<String> tierNames = new HashSet<>();
        for (JsonNode t : tiers()) {
            String n = t.path("name").asText("");
            if (n.isBlank()) out.add("Có hạng vé chưa có tên");
            if (!tierNames.add(n)) out.add("Hạng vé bị trùng tên: " + n);
            if (t.path("price").asLong(0) <= 0) out.add("Hạng vé " + n + ": giá phải lớn hơn 0");
            if (t.path("description").asText("").length() > 300) out.add("Hạng vé " + n + ": mô tả dài quá 300 ký tự (database giới hạn 300)");
            if (n.length() > 80) out.add("Hạng vé " + n + ": tên dài quá 80 ký tự");
        }
        if (tiers().isEmpty()) out.add("Chưa có hạng vé nào");
        Set<String> codes = new HashSet<>();
        Set<String> usedTiers = new HashSet<>();
        for (ObjectNode s : sectionList()) {
            String code = s.path("code").asText("");
            if (code.isBlank()) out.add("Có khu chưa có mã");
            else if (code.length() > 20) out.add("Khu " + code + ": mã dài quá 20 ký tự");
            if (!codes.add(code)) out.add("Mã khu bị trùng: " + code);
            String tier = s.path("tier").asText("");
            usedTiers.add(tier);
            if (!tierNames.contains(tier)) out.add("Khu " + code + ": hạng vé \"" + tier + "\" không có trong bảng hạng vé");
            if (!s.has("grid") && polygon(s).size() < 3) out.add("Khu " + code + " cần đa giác ít nhất 3 điểm");
            if (!s.has("grid") && (s.path("spacing").path(0).asDouble(0) <= 0 || s.path("spacing").path(1).asDouble(0) <= 0)) {
                out.add("Khu " + code + ": spacing (khoảng cách ghế, hàng) phải lớn hơn 0");
            }
            if (seatsOf(s).isEmpty()) out.add("Khu " + code + " không chứa được ghế nào (đa giác quá nhỏ hoặc spacing quá lớn)");
            if (s.path("name").asText("").length() > 100) out.add("Khu " + code + ": tên dài quá 100 ký tự");
        }
        if (sections().isEmpty()) out.add("Chưa vẽ khu nào");
        for (String t : tierNames) if (!usedTiers.contains(t)) out.add("Hạng vé " + t + " chưa gán cho khu nào (vẫn import được)");
        if (!root.has("event")) out.add("Thiếu phần \"event\" (tab Sự kiện) – importer cần nó để tạo sự kiện");
        return out;
    }

    private static ObjectNode obj(ObjectNode parent, String key) {
        JsonNode n = parent.get(key);
        if (n instanceof ObjectNode o) return o;
        return parent.putObject(key);
    }

    private static ArrayNode arr(ObjectNode parent, String key) {
        JsonNode n = parent.get(key);
        if (n instanceof ArrayNode a) return a;
        return parent.putArray(key);
    }
}
