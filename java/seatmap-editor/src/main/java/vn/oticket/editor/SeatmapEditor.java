package vn.oticket.editor;

import java.io.File;
import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Deque;
import java.util.List;
import java.util.Locale;
import java.util.Optional;
import java.util.function.Consumer;

import javafx.application.Application;
import javafx.application.Platform;
import javafx.beans.property.SimpleStringProperty;
import javafx.collections.FXCollections;
import javafx.collections.ObservableList;
import javafx.geometry.Insets;
import javafx.geometry.Orientation;
import javafx.geometry.VPos;
import javafx.scene.Node;
import javafx.scene.Scene;
import javafx.scene.canvas.Canvas;
import javafx.scene.canvas.GraphicsContext;
import javafx.scene.control.Alert;
import javafx.scene.control.Button;
import javafx.scene.control.ButtonType;
import javafx.scene.control.CheckBox;
import javafx.scene.control.ComboBox;
import javafx.scene.control.Label;
import javafx.scene.control.ListCell;
import javafx.scene.control.ListView;
import javafx.scene.control.Separator;
import javafx.scene.control.SplitPane;
import javafx.scene.control.Tab;
import javafx.scene.control.TabPane;
import javafx.scene.control.TableCell;
import javafx.scene.control.TableColumn;
import javafx.scene.control.TableView;
import javafx.scene.control.TextArea;
import javafx.scene.control.TextField;
import javafx.scene.control.TextInputControl;
import javafx.scene.control.TextInputDialog;
import javafx.scene.control.ToggleButton;
import javafx.scene.control.ToggleGroup;
import javafx.scene.control.ToolBar;
import javafx.scene.control.Tooltip;
import javafx.scene.control.cell.TextFieldTableCell;
import javafx.scene.image.Image;
import javafx.scene.input.KeyCode;
import javafx.scene.input.KeyEvent;
import javafx.scene.input.MouseButton;
import javafx.scene.input.MouseEvent;
import javafx.scene.input.ScrollEvent;
import javafx.scene.layout.BorderPane;
import javafx.scene.layout.GridPane;
import javafx.scene.layout.HBox;
import javafx.scene.layout.Pane;
import javafx.scene.layout.Priority;
import javafx.scene.layout.Region;
import javafx.scene.layout.VBox;
import javafx.scene.paint.Color;
import javafx.scene.shape.Rectangle;
import javafx.scene.text.Font;
import javafx.scene.text.FontWeight;
import javafx.scene.text.TextAlignment;
import javafx.stage.FileChooser;
import javafx.stage.Stage;
import javafx.util.converter.DefaultStringConverter;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;

/**
 * OTICKET seatmap editor.
 *
 * <p>Workflow: open the organizer's seatmap image → click the middle of the stage front edge (origin) → measure a
 * known distance (scale) → draw the stage and every zone polygon → set tier / kind / spacing / facing per zone →
 * check the seat preview → save the layout JSON → {@code npm run import-layout -- <file>}.
 */
public class SeatmapEditor extends Application {

    enum Tool { SELECT, ORIGIN, SCALE, ZONE, STAGE, PLATFORM, FEATURE }

    private static final Color ORIGIN_COLOR = Color.web("#FF3B30");
    private static final Color BRAND = Color.web("#00C853");

    private Stage window;
    private LayoutDoc doc = LayoutDoc.empty();
    private Image image;
    private boolean dirty;
    private final Deque<ObjectNode> undo = new ArrayDeque<>();

    // view
    private final Canvas canvas = new Canvas(900, 700);
    private double zoom = 1, panX = 20, panY = 20;
    private boolean showSeats = true, showImage = true;

    // interaction
    private Tool tool = Tool.SELECT;
    private final List<double[]> draft = new ArrayList<>();
    private double[] mousePx = {0, 0};
    private double[] firstClick;   // scale tool / rectangle tools
    private ObjectNode selected;
    private int dragVertex = -1;
    private boolean dragZone, dragPan, dragged;
    private double[] dragFrom;
    private double pressX, pressY;

    // panels
    private final ListView<ObjectNode> zoneList = new ListView<>();
    private final TableView<ObjectNode> tierTable = new TableView<>();
    private final Label status = new Label();
    private final Label hint = new Label();
    private ZoneForm zoneForm;
    private StageForm stageForm;
    private final TextArea eventJson = new TextArea();
    private final ToggleGroup tools = new ToggleGroup();

    @Override
    public void start(Stage stage) {
        window = stage;
        if (doc.tiers().isEmpty()) addDefaultTier();

        Pane canvasHolder = new Pane(canvas);
        canvasHolder.setStyle("-fx-background-color: #1b1b1f;");
        canvas.widthProperty().bind(canvasHolder.widthProperty());
        canvas.heightProperty().bind(canvasHolder.heightProperty());
        canvas.widthProperty().addListener((o, a, b) -> redraw());
        canvas.heightProperty().addListener((o, a, b) -> redraw());
        canvasHolder.setMinSize(200, 200);
        wireCanvas();

        TabPane tabs = new TabPane(
                new Tab("Khu", zonesPanel()),
                new Tab("Hạng vé", tiersPanel()),
                new Tab("Ảnh & sân khấu", stagePanel()),
                new Tab("Sự kiện", eventPanel()));
        tabs.setTabClosingPolicy(TabPane.TabClosingPolicy.UNAVAILABLE);
        tabs.setMinWidth(340);

        SplitPane split = new SplitPane(canvasHolder, tabs);
        split.setDividerPositions(0.68);

        hint.setStyle("-fx-text-fill: #555;");
        HBox bottom = new HBox(16, status, spacer(), hint);
        bottom.setPadding(new Insets(4, 10, 4, 10));

        BorderPane root = new BorderPane(split, toolbar(), null, bottom, null);
        Scene scene = new Scene(root, 1400, 860);
        scene.addEventFilter(KeyEvent.KEY_PRESSED, this::onKey);
        stage.setScene(scene);
        stage.setMaximized(true);
        stage.setOnCloseRequest(e -> {
            if (!confirmDiscard()) e.consume();
        });
        stage.show();

        List<String> args = getParameters().getRaw();
        if (!args.isEmpty()) openLayout(Path.of(args.get(0)));
        else refreshAll();
        setTool(Tool.SELECT);
    }

    // =====================================================================
    // Toolbar and files
    // =====================================================================

    private ToolBar toolbar() {
        Button neu = button("Mới", "Layout trống", e -> {
            if (!confirmDiscard()) return;
            doc = LayoutDoc.empty();
            addDefaultTier();
            image = null;
            undo.clear();
            selected = null;
            dirty = false;
            refreshAll();
        });
        Button open = button("Mở layout…", "Mở file database/layouts/*.json", e -> {
            if (!confirmDiscard()) return;
            FileChooser fc = chooser("Mở layout", "Layout JSON", "*.json");
            File f = fc.showOpenDialog(window);
            if (f != null) openLayout(f.toPath());
        });
        Button img = button("Mở ảnh sơ đồ…", "Ảnh seatmap của ban tổ chức (PNG / JPG)", e -> chooseImage());
        Button save = button("Lưu", "Ctrl+S", e -> save(false));
        Button saveAs = button("Lưu thành…", null, e -> save(true));
        Button check = button("Kiểm tra", "Các lỗi importer sẽ báo", e -> showProblems(false));
        Button fit = button("Vừa khung", "Phím 0", e -> fitView());

        ToolBar bar = new ToolBar(neu, open, img, save, saveAs, check, new Separator(Orientation.VERTICAL));
        String[][] spec = {
                {"SELECT", "Chọn (V)", "Chọn / kéo khu, kéo đỉnh; nhấp đúp lên cạnh để thêm đỉnh, chuột phải lên đỉnh để xoá"},
                {"ORIGIN", "Gốc (O)", "Nhấp vào GIỮA MÉP TRƯỚC sân khấu: gốc tọa độ (0, 0)"},
                {"SCALE", "Tỉ lệ (K)", "Nhấp 2 điểm có khoảng cách thật đã biết (ví dụ bề rộng sân khấu), rồi nhập số mét"},
                {"ZONE", "Vẽ khu (P)", "Nhấp từng đỉnh; Enter / nhấp đúp / nhấp lại đỉnh đầu để đóng; Esc để huỷ"},
                {"STAGE", "Sân khấu (S)", "Kéo một hình chữ nhật cho sân khấu chính"},
                {"PLATFORM", "Bục (B)", "Nhấp vào tâm bục phụ / sân khấu B"},
                {"FEATURE", "Hạng mục (F)", "Kéo hình chữ nhật: FOH, tháp đèn, cột..."},
        };
        for (String[] s : spec) {
            ToggleButton b = new ToggleButton(s[1]);
            b.setTooltip(new Tooltip(s[2]));
            b.setUserData(Tool.valueOf(s[0]));
            b.setToggleGroup(tools);
            bar.getItems().add(b);
        }
        tools.selectedToggleProperty().addListener((o, a, b) -> {
            if (b == null) {
                a.setSelected(true); // keep one tool active
                return;
            }
            setTool((Tool) b.getUserData());
        });
        CheckBox seats = new CheckBox("Hiện ghế");
        seats.setSelected(true);
        seats.setOnAction(e -> {
            showSeats = seats.isSelected();
            redraw();
        });
        CheckBox pic = new CheckBox("Hiện ảnh");
        pic.setSelected(true);
        pic.setOnAction(e -> {
            showImage = pic.isSelected();
            redraw();
        });
        bar.getItems().addAll(new Separator(Orientation.VERTICAL), seats, pic, fit);
        return bar;
    }

    private void setTool(Tool t) {
        tool = t;
        draft.clear();
        firstClick = null;
        for (var toggle : tools.getToggles()) if (toggle.getUserData() == t) toggle.setSelected(true);
        hint.setText(switch (t) {
            case SELECT -> "Chọn: kéo khu / đỉnh · nhấp đúp cạnh = thêm đỉnh · chuột phải đỉnh = xoá · phím mũi tên = dịch 1px · Delete = xoá khu";
            case ORIGIN -> "Nhấp vào giữa mép trước sân khấu";
            case SCALE -> "Nhấp điểm thứ nhất của đoạn đã biết chiều dài";
            case ZONE -> "Nhấp các đỉnh của khu, Enter để đóng";
            case STAGE -> "Kéo hình chữ nhật sân khấu";
            case PLATFORM -> "Nhấp vào tâm bục";
            case FEATURE -> "Kéo hình chữ nhật của hạng mục (FOH...)";
        } + "   ·   Lăn chuột = phóng to · chuột phải / giữa kéo = di chuyển");
        canvas.setCursor(t == Tool.SELECT ? javafx.scene.Cursor.DEFAULT : javafx.scene.Cursor.CROSSHAIR);
        redraw();
    }

    private void openLayout(Path p) {
        try {
            doc = LayoutDoc.load(p);
        } catch (IOException ex) {
            error("Không mở được layout", ex.getMessage());
            return;
        }
        undo.clear();
        selected = null;
        dirty = false;
        image = null;
        Path img = findImage(p, doc.image().path("file").asText(""));
        if (img != null) loadImage(img);
        else if (!doc.image().path("file").asText("").isBlank()) {
            info("Không tìm thấy ảnh", "Không thấy " + doc.image().path("file").asText()
                    + " trong frontend/public. Hãy dùng \"Mở ảnh sơ đồ…\" để chọn ảnh (đường dẫn web trong file được giữ nguyên).");
        }
        refreshAll();
        fitView();
    }

    /** Looks for frontend/public + web path, walking up from the layout file (database/layouts/x.json -> repo root). */
    private static Path findImage(Path layout, String web) {
        if (web.isBlank() || !web.startsWith("/")) return null;
        for (Path dir = layout.toAbsolutePath().getParent(); dir != null; dir = dir.getParent()) {
            Path f = dir.resolve("frontend/public").resolve(web.substring(1));
            if (Files.isReadable(f)) return f;
        }
        return null;
    }

    private void chooseImage() {
        FileChooser fc = chooser("Ảnh sơ đồ", "Ảnh", "*.png", "*.jpg", "*.jpeg", "*.webp", "*.gif");
        File f = fc.showOpenDialog(window);
        if (f == null) return;
        loadImage(f.toPath());
        // Web path: derived from frontend/public when the image is already inside it
        String norm = f.getAbsolutePath().replace('\\', '/');
        int i = norm.indexOf("/frontend/public/");
        pushUndo();
        if (i >= 0) {
            doc.image().put("file", norm.substring(i + "/frontend/public".length()));
        } else if (doc.image().path("file").asText("").isBlank()) {
            String slug = doc.root.path("event").path("slug").asText("su-kien-moi");
            doc.image().put("file", "/images/events/" + slug + "/" + f.getName());
            info("Nhớ chép ảnh vào website", "Ảnh chưa nằm trong frontend/public. Hãy chép nó vào frontend/public"
                    + doc.image().path("file").asText() + " (hoặc sửa đường dẫn ở tab \"Ảnh & sân khấu\").");
        }
        if (!doc.image().has("origin") || doc.origin()[0] == 0 && doc.origin()[1] == 0) {
            doc.setOrigin(image.getWidth() / 2, image.getHeight() * 0.25);
        }
        changed();
        refreshAll();
        fitView();
    }

    private void loadImage(Path p) {
        Image img = new Image(p.toUri().toString());
        if (img.isError()) {
            error("Không đọc được ảnh", String.valueOf(img.getException()));
            return;
        }
        image = img;
        redraw();
    }

    private void save(boolean as) {
        Path target = doc.file;
        if (as || target == null) {
            FileChooser fc = chooser("Lưu layout", "Layout JSON", "*.json");
            fc.setInitialFileName(doc.root.path("event").path("slug").asText("layout") + ".json");
            File f = fc.showSaveDialog(window);
            if (f == null) return;
            target = f.toPath();
        }
        try {
            doc.save(target);
            dirty = false;
            updateTitle();
            showProblems(true);
        } catch (IOException ex) {
            error("Không lưu được", ex.getMessage());
        }
    }

    private void showProblems(boolean afterSave) {
        List<String> p = doc.validate();
        String cmd = doc.file == null ? "" : "\n\nNạp vào database:\ncd backend && npm run import-layout -- " + importPath(doc.file);
        if (p.isEmpty()) {
            info(afterSave ? "Đã lưu" : "Không có lỗi", "Layout sẵn sàng: " + totalSeats() + " chỗ trong " + doc.sections().size() + " khu." + cmd);
        } else {
            Alert a = new Alert(Alert.AlertType.WARNING);
            a.initOwner(window);
            a.setTitle(afterSave ? "Đã lưu, nhưng còn vấn đề" : "Kiểm tra layout");
            a.setHeaderText(p.size() + " vấn đề cần xem:");
            TextArea t = new TextArea(String.join("\n", p.stream().map(s -> "• " + s).toList()) + cmd);
            t.setEditable(false);
            t.setWrapText(true);
            t.setPrefSize(620, 300);
            a.getDialogPane().setContent(t);
            a.showAndWait();
        }
    }

    /** Path as typed from the backend folder, e.g. ../database/layouts/x.json */
    private static String importPath(Path file) {
        String norm = file.toAbsolutePath().toString().replace('\\', '/');
        int i = norm.indexOf("/database/layouts/");
        return i >= 0 ? ".." + norm.substring(i) : '"' + norm + '"';
    }

    private boolean confirmDiscard() {
        if (!dirty) return true;
        Alert a = new Alert(Alert.AlertType.CONFIRMATION, "Layout có thay đổi chưa lưu. Bỏ các thay đổi này?", ButtonType.YES, ButtonType.NO);
        a.initOwner(window);
        a.setHeaderText(null);
        return a.showAndWait().orElse(ButtonType.NO) == ButtonType.YES;
    }

    // =====================================================================
    // Canvas: view transform, drawing
    // =====================================================================

    private double[] toImage(double sx, double sy) {
        return new double[] {(sx - panX) / zoom, (sy - panY) / zoom};
    }

    private void fitView() {
        double w = image != null ? image.getWidth() : 1600, h = image != null ? image.getHeight() : 1200;
        double cw = Math.max(100, canvas.getWidth()), ch = Math.max(100, canvas.getHeight());
        zoom = Math.min((cw - 40) / w, (ch - 40) / h);
        panX = (cw - w * zoom) / 2;
        panY = (ch - h * zoom) / 2;
        redraw();
    }

    private void redraw() {
        GraphicsContext g = canvas.getGraphicsContext2D();
        g.setTransform(1, 0, 0, 1, 0, 0);
        g.setFill(Color.web("#1b1b1f"));
        g.fillRect(0, 0, canvas.getWidth(), canvas.getHeight());
        g.setTransform(zoom, 0, 0, zoom, panX, panY);
        double px = 1 / zoom; // one screen pixel in image pixels

        if (image != null && showImage) {
            g.setGlobalAlpha(0.9);
            g.drawImage(image, 0, 0);
            g.setGlobalAlpha(1);
        } else if (image != null) {
            g.setStroke(Color.web("#444"));
            g.setLineWidth(px);
            g.strokeRect(0, 0, image.getWidth(), image.getHeight());
        }

        drawStage(g, px);

        int total = 0;
        for (ObjectNode s : doc.sectionList()) {
            Color c = color(doc.tierColor(s.path("tier").asText()));
            List<double[]> poly = LayoutDoc.polygon(s);
            boolean sel = s == selected;
            if (poly.size() >= 3) {
                double[][] xy = split(poly);
                g.setFill(c.deriveColor(0, 1, 1, sel ? 0.42 : 0.28));
                g.fillPolygon(xy[0], xy[1], poly.size());
                g.setStroke(sel ? Color.WHITE : c);
                g.setLineWidth((sel ? 2.5 : 1.5) * px);
                g.strokePolygon(xy[0], xy[1], poly.size());
            }
            List<SeatFill.Seat> seats = doc.seatsOf(s);
            total += seats.size();
            if (showSeats && !seats.isEmpty()) {
                double pitch = Math.max(0.2, s.path("spacing").path(0).asDouble(0.5));
                double r = Math.max(1.2 * px, pitch / doc.scale() * 0.32);
                g.setFill("standing".equals(s.path("kind").asText()) ? c.deriveColor(0, 1, 1.3, 0.75) : c.brighter());
                for (SeatFill.Seat seat : seats) {
                    double[] p = doc.toPixels(seat.x(), seat.y());
                    g.fillOval(p[0] - r, p[1] - r, 2 * r, 2 * r);
                }
            }
            if (poly.size() >= 3) {
                double[] ct = centroid(poly);
                label(g, s.path("code").asText() + "  " + seats.size(), ct[0], ct[1], px, sel);
                if (sel) {
                    drawFacing(g, s, ct, px);
                    g.setFill(Color.WHITE);
                    g.setStroke(Color.BLACK);
                    g.setLineWidth(px);
                    for (double[] v : poly) {
                        g.fillRect(v[0] - 4 * px, v[1] - 4 * px, 8 * px, 8 * px);
                        g.strokeRect(v[0] - 4 * px, v[1] - 4 * px, 8 * px, 8 * px);
                    }
                }
            }
        }

        // Origin crosshair
        double[] o = doc.origin();
        g.setStroke(ORIGIN_COLOR);
        g.setLineWidth(2 * px);
        g.strokeLine(o[0] - 14 * px, o[1], o[0] + 14 * px, o[1]);
        g.strokeLine(o[0], o[1] - 14 * px, o[0], o[1] + 14 * px);
        g.strokeOval(o[0] - 6 * px, o[1] - 6 * px, 12 * px, 12 * px);
        g.setFill(ORIGIN_COLOR);
        g.setFont(Font.font("System", FontWeight.BOLD, 11 * px));
        g.setTextAlign(TextAlignment.LEFT);
        g.setTextBaseline(VPos.TOP);
        g.fillText("gốc (0, 0)", o[0] + 9 * px, o[1] + 6 * px);

        drawDraft(g, px);
        status.setText(String.format(Locale.ROOT, "%.0f, %.0f px  →  %s m   ·   %d khu · %d chỗ   ·   %.0f%%   ·   tỉ lệ %s m/px",
                mousePx[0], mousePx[1], fmtM(doc.toMeters(mousePx[0], mousePx[1])), doc.sections().size(), total, zoom * 100,
                trim(doc.scale())));
    }

    private void drawStage(GraphicsContext g, double px) {
        JsonNode r = doc.stage().path("rect");
        if (r.isArray() && r.size() == 4) {
            double x0 = Math.min(r.get(0).asDouble(), r.get(2).asDouble()), y0 = Math.min(r.get(1).asDouble(), r.get(3).asDouble());
            double w = Math.abs(r.get(2).asDouble() - r.get(0).asDouble()), h = Math.abs(r.get(3).asDouble() - r.get(1).asDouble());
            g.setFill(Color.web("#000000", 0.45));
            g.fillRect(x0, y0, w, h);
            g.setStroke(BRAND);
            g.setLineWidth(2 * px);
            g.strokeRect(x0, y0, w, h);
            label(g, "SÂN KHẤU", x0 + w / 2, y0 + h / 2, px, false);
        }
        g.setLineWidth(1.5 * px);
        for (JsonNode p : doc.platforms()) {
            double cx = p.path("center").path(0).asDouble(), cy = p.path("center").path(1).asDouble(), s = p.path("size").asDouble(40) / 2;
            g.setFill(Color.web("#00C853", 0.3));
            g.setStroke(BRAND);
            switch (p.path("shape").asText("diamond")) {
                case "round" -> {
                    g.fillOval(cx - s, cy - s, 2 * s, 2 * s);
                    g.strokeOval(cx - s, cy - s, 2 * s, 2 * s);
                }
                case "square" -> {
                    g.fillRect(cx - s, cy - s, 2 * s, 2 * s);
                    g.strokeRect(cx - s, cy - s, 2 * s, 2 * s);
                }
                default -> {
                    double[] xs = {cx, cx + s, cx, cx - s}, ys = {cy - s, cy, cy + s, cy};
                    g.fillPolygon(xs, ys, 4);
                    g.strokePolygon(xs, ys, 4);
                }
            }
        }
        for (JsonNode f : doc.features()) {
            JsonNode r2 = f.path("rect");
            if (r2.size() != 4) continue;
            double x0 = Math.min(r2.get(0).asDouble(), r2.get(2).asDouble()), y0 = Math.min(r2.get(1).asDouble(), r2.get(3).asDouble());
            double w = Math.abs(r2.get(2).asDouble() - r2.get(0).asDouble()), h = Math.abs(r2.get(3).asDouble() - r2.get(1).asDouble());
            g.setFill(Color.web("#607D8B", 0.45));
            g.fillRect(x0, y0, w, h);
            g.setStroke(Color.web("#90A4AE"));
            g.strokeRect(x0, y0, w, h);
            label(g, f.path("label").asText("?"), x0 + w / 2, y0 + h / 2, px, false);
        }
    }

    private void drawFacing(GraphicsContext g, ObjectNode s, double[] ct, double px) {
        JsonNode f = s.path("facing");
        double[] d = SeatFill.normalize(f.path(0).asDouble(0), f.path(1).asDouble(-1));
        double len = 46 * px;
        double ex = ct[0] + d[0] * len, ey = ct[1] + d[1] * len;
        g.setStroke(Color.web("#FFD54F"));
        g.setLineWidth(2.5 * px);
        g.strokeLine(ct[0], ct[1], ex, ey);
        double a = Math.atan2(d[1], d[0]);
        double h = 9 * px;
        g.strokeLine(ex, ey, ex - h * Math.cos(a - 0.5), ey - h * Math.sin(a - 0.5));
        g.strokeLine(ex, ey, ex - h * Math.cos(a + 0.5), ey - h * Math.sin(a + 0.5));
    }

    private void drawDraft(GraphicsContext g, double px) {
        g.setStroke(Color.web("#FFD54F"));
        g.setFill(Color.web("#FFD54F"));
        g.setLineWidth(2 * px);
        if (tool == Tool.ZONE && !draft.isEmpty()) {
            for (int i = 0; i < draft.size(); i++) {
                double[] a = draft.get(i);
                double[] b = i + 1 < draft.size() ? draft.get(i + 1) : mousePx;
                g.strokeLine(a[0], a[1], b[0], b[1]);
                g.fillOval(a[0] - 3.5 * px, a[1] - 3.5 * px, 7 * px, 7 * px);
            }
            if (draft.size() >= 3 && near(mousePx, draft.get(0), 9 * px)) {
                g.strokeOval(draft.get(0)[0] - 8 * px, draft.get(0)[1] - 8 * px, 16 * px, 16 * px);
            }
        }
        if (firstClick != null) {
            if (tool == Tool.SCALE) {
                g.setLineDashes(6 * px, 4 * px);
                g.strokeLine(firstClick[0], firstClick[1], mousePx[0], mousePx[1]);
                g.setLineDashes();
                label(g, String.format(Locale.ROOT, "%.0f px", Math.hypot(mousePx[0] - firstClick[0], mousePx[1] - firstClick[1])),
                        mousePx[0], mousePx[1] - 14 * px, px, true);
            } else if (tool == Tool.STAGE || tool == Tool.FEATURE) {
                double x0 = Math.min(firstClick[0], mousePx[0]), y0 = Math.min(firstClick[1], mousePx[1]);
                g.setLineDashes(6 * px, 4 * px);
                g.strokeRect(x0, y0, Math.abs(mousePx[0] - firstClick[0]), Math.abs(mousePx[1] - firstClick[1]));
                g.setLineDashes();
            }
        }
    }

    private void label(GraphicsContext g, String text, double x, double y, double px, boolean strong) {
        g.setFont(Font.font("System", FontWeight.BOLD, 12 * px));
        g.setTextAlign(TextAlignment.CENTER);
        g.setTextBaseline(VPos.CENTER);
        g.setStroke(Color.web("#000000", 0.85));
        g.setLineWidth(3 * px);
        g.strokeText(text, x, y);
        g.setFill(strong ? Color.web("#FFD54F") : Color.WHITE);
        g.fillText(text, x, y);
    }

    // =====================================================================
    // Canvas: mouse and keyboard
    // =====================================================================

    private void wireCanvas() {
        canvas.setFocusTraversable(true);
        canvas.addEventHandler(ScrollEvent.SCROLL, e -> {
            double k = e.getDeltaY() > 0 ? 1.15 : 1 / 1.15;
            double nz = Math.max(0.05, Math.min(12, zoom * k));
            k = nz / zoom;
            panX = e.getX() - (e.getX() - panX) * k;
            panY = e.getY() - (e.getY() - panY) * k;
            zoom = nz;
            redraw();
        });
        canvas.setOnMouseMoved(e -> {
            mousePx = toImage(e.getX(), e.getY());
            redraw();
        });
        canvas.setOnMousePressed(this::onPress);
        canvas.setOnMouseDragged(this::onDrag);
        canvas.setOnMouseReleased(this::onRelease);
    }

    private void onPress(MouseEvent e) {
        canvas.requestFocus();
        double[] p = toImage(e.getX(), e.getY());
        mousePx = p;
        pressX = e.getX();
        pressY = e.getY();
        dragged = false;
        if (e.getButton() == MouseButton.MIDDLE || e.getButton() == MouseButton.SECONDARY) {
            dragPan = true;
            return;
        }
        if (e.getButton() != MouseButton.PRIMARY) return;
        double tol = 7 / zoom;
        switch (tool) {
            case SELECT -> {
                if (selected != null) {
                    List<double[]> poly = LayoutDoc.polygon(selected);
                    int v = vertexAt(poly, p, tol);
                    if (v >= 0) {
                        pushUndo();
                        dragVertex = v;
                        return;
                    }
                    if (e.getClickCount() == 2) {
                        int edge = edgeAt(poly, p, tol * 1.5);
                        if (edge >= 0) {
                            pushUndo();
                            poly.add(edge + 1, new double[] {Math.round(p[0]), Math.round(p[1])});
                            LayoutDoc.setPolygon(selected, poly);
                            changed();
                            redraw();
                            return;
                        }
                    }
                }
                ObjectNode hit = zoneAt(p);
                select(hit);
                if (hit != null) {
                    pushUndo();
                    dragZone = true;
                    dragFrom = p;
                }
            }
            case ORIGIN -> {
                pushUndo();
                doc.setOrigin(p[0], p[1]);
                changed();
                refreshForms();
                redraw();
            }
            case SCALE -> {
                if (firstClick == null) {
                    firstClick = p;
                    hint.setText("Nhấp điểm thứ hai");
                } else {
                    double dist = Math.hypot(p[0] - firstClick[0], p[1] - firstClick[1]);
                    firstClick = null;
                    askScale(dist);
                    setTool(Tool.SELECT);
                }
            }
            case ZONE -> {
                if (draft.size() >= 3 && (e.getClickCount() == 2 || near(p, draft.get(0), 9 / zoom))) {
                    closeDraft();
                } else {
                    draft.add(new double[] {Math.round(p[0]), Math.round(p[1])});
                }
                redraw();
            }
            case STAGE, FEATURE -> firstClick = p;
            case PLATFORM -> addPlatform(p);
        }
    }

    private void onDrag(MouseEvent e) {
        double[] p = toImage(e.getX(), e.getY());
        if (Math.hypot(e.getX() - pressX, e.getY() - pressY) > 3) dragged = true;
        if (dragPan) {
            panX += e.getX() - pressX;
            panY += e.getY() - pressY;
            pressX = e.getX();
            pressY = e.getY();
            redraw();
            return;
        }
        mousePx = p;
        if (dragVertex >= 0 && selected != null) {
            List<double[]> poly = LayoutDoc.polygon(selected);
            poly.set(dragVertex, new double[] {Math.round(p[0]), Math.round(p[1])});
            LayoutDoc.setPolygon(selected, poly);
            changed();
        } else if (dragZone && selected != null) {
            double dx = Math.round(p[0] - dragFrom[0]), dy = Math.round(p[1] - dragFrom[1]);
            if (dx != 0 || dy != 0) {
                moveSelected(dx, dy);
                dragFrom = new double[] {dragFrom[0] + dx, dragFrom[1] + dy};
            }
        }
        redraw();
    }

    private void onRelease(MouseEvent e) {
        double[] p = toImage(e.getX(), e.getY());
        if (dragPan) {
            dragPan = false;
            // A right click without moving on a vertex deletes it
            if (!dragged && e.getButton() == MouseButton.SECONDARY && tool == Tool.SELECT && selected != null) {
                List<double[]> poly = LayoutDoc.polygon(selected);
                int v = vertexAt(poly, p, 7 / zoom);
                if (v >= 0 && poly.size() > 3) {
                    pushUndo();
                    poly.remove(v);
                    LayoutDoc.setPolygon(selected, poly);
                    changed();
                    redraw();
                }
            }
            return;
        }
        if (dragVertex >= 0 || dragZone) {
            if (!dragged) undo.poll(); // a plain click did not change anything
            dragVertex = -1;
            dragZone = false;
            zoneList.refresh();
            return;
        }
        if ((tool == Tool.STAGE || tool == Tool.FEATURE) && firstClick != null) {
            long[] r = {Math.round(Math.min(firstClick[0], p[0])), Math.round(Math.min(firstClick[1], p[1])),
                    Math.round(Math.max(firstClick[0], p[0])), Math.round(Math.max(firstClick[1], p[1]))};
            firstClick = null;
            if (r[2] - r[0] < 3 || r[3] - r[1] < 3) {
                redraw();
                return;
            }
            if (tool == Tool.STAGE) {
                pushUndo();
                ArrayNode a = doc.stage().putArray("rect");
                for (long v : r) a.add(v);
                changed();
            } else {
                addFeature(r);
            }
            refreshForms();
            redraw();
        }
    }

    private void onKey(KeyEvent e) {
        boolean typing = window.getScene().getFocusOwner() instanceof TextInputControl;
        if (e.isShortcutDown() && e.getCode() == KeyCode.S) {
            save(e.isShiftDown());
            e.consume();
            return;
        }
        if (typing) return;
        if (e.isShortcutDown() && e.getCode() == KeyCode.Z) {
            undo();
            e.consume();
            return;
        }
        switch (e.getCode()) {
            case ENTER -> {
                if (tool == Tool.ZONE && draft.size() >= 3) closeDraft();
            }
            case ESCAPE -> {
                if (!draft.isEmpty() || firstClick != null) {
                    draft.clear();
                    firstClick = null;
                } else {
                    select(null);
                }
                redraw();
            }
            case DELETE, BACK_SPACE -> deleteSelected();
            case LEFT, RIGHT, UP, DOWN -> {
                if (selected == null) return;
                int step = e.isShiftDown() ? 10 : 1;
                pushUndo();
                moveSelected(e.getCode() == KeyCode.LEFT ? -step : e.getCode() == KeyCode.RIGHT ? step : 0,
                        e.getCode() == KeyCode.UP ? -step : e.getCode() == KeyCode.DOWN ? step : 0);
                redraw();
            }
            case V -> setTool(Tool.SELECT);
            case O -> setTool(Tool.ORIGIN);
            case K -> setTool(Tool.SCALE);
            case P -> setTool(Tool.ZONE);
            case S -> setTool(Tool.STAGE);
            case B -> setTool(Tool.PLATFORM);
            case F -> setTool(Tool.FEATURE);
            case DIGIT0, NUMPAD0 -> fitView();
            default -> {
                return;
            }
        }
        e.consume();
    }

    // =====================================================================
    // Edits
    // =====================================================================

    private void closeDraft() {
        pushUndo();
        ObjectNode s = doc.addSection(new ArrayList<>(draft));
        // Copy the look of the previously selected zone (usually drawing several similar blocks in a row)
        if (selected != null) {
            for (String k : List.of("kind", "tier", "spacing", "base", "rise", "assignment", "seat_pad")) {
                if (selected.has(k)) s.set(k, selected.get(k).deepCopy());
            }
        }
        s.set("facing", facingToStage(s));
        draft.clear();
        changed();
        refreshZones();
        select(s);
        redraw();
    }

    private void moveSelected(double dx, double dy) {
        List<double[]> poly = LayoutDoc.polygon(selected);
        for (double[] v : poly) {
            v[0] += dx;
            v[1] += dy;
        }
        LayoutDoc.setPolygon(selected, poly);
        changed();
    }

    private void deleteSelected() {
        if (selected == null) return;
        pushUndo();
        ArrayNode arr = doc.sections();
        for (int i = 0; i < arr.size(); i++) {
            if (arr.get(i) == selected) {
                arr.remove(i);
                break;
            }
        }
        selected = null;
        changed();
        refreshZones();
        redraw();
    }

    /** Mirror copy across the vertical line through the origin (most venues are symmetric). */
    private void mirrorSelected() {
        if (selected == null) return;
        pushUndo();
        double ox = doc.origin()[0];
        ObjectNode copy = selected.deepCopy();
        List<double[]> poly = LayoutDoc.polygon(selected);
        List<double[]> m = new ArrayList<>();
        for (int i = poly.size() - 1; i >= 0; i--) m.add(new double[] {2 * ox - poly.get(i)[0], poly.get(i)[1]});
        LayoutDoc.setPolygon(copy, m);
        JsonNode f = selected.path("facing");
        if (f.isArray() && f.size() == 2) copy.putArray("facing").add(-f.get(0).asDouble()).add(f.get(1).asDouble());
        String code = selected.path("code").asText();
        String swapped = swapSide(code);
        copy.put("code", doc.uniqueCode(swapped.equals(code) ? code + "-M" : swapped));
        String name = selected.path("name").asText();
        String swappedName = swapSide(name);
        copy.put("name", swappedName.equals(name) ? name + " (đối xứng)" : swappedName);
        doc.sections().add(copy);
        changed();
        refreshZones();
        select(copy);
        redraw();
    }

    /** "LAKE-L" <-> "LAKE-R", "SWO-R1" <-> "SWO-L1", "Trái" <-> "Phải". */
    static String swapSide(String s) {
        String[][] pairs = {{"-L", "-R"}, {"_L", "_R"}, {" L", " R"}, {"Trái", "Phải"}, {"trái", "phải"}};
        for (String[] p : pairs) {
            int a = s.lastIndexOf(p[0]), b = s.lastIndexOf(p[1]);
            if (a >= 0 && (a + p[0].length() == s.length() || !Character.isLetter(s.charAt(a + p[0].length())))) {
                return s.substring(0, a) + p[1] + s.substring(a + p[0].length());
            }
            if (b >= 0 && (b + p[1].length() == s.length() || !Character.isLetter(s.charAt(b + p[1].length())))) {
                return s.substring(0, b) + p[0] + s.substring(b + p[1].length());
            }
        }
        return s;
    }

    /** Facing vector from the zone's centroid towards the nearest point of the stage (or the origin). */
    private ArrayNode facingToStage(ObjectNode s) {
        List<double[]> poly = LayoutDoc.polygon(s);
        double[] c = centroid(poly);
        double[] target = doc.origin();
        JsonNode r = doc.stage().path("rect");
        if (r.isArray() && r.size() == 4) {
            double x0 = Math.min(r.get(0).asDouble(), r.get(2).asDouble()), x1 = Math.max(r.get(0).asDouble(), r.get(2).asDouble());
            double y0 = Math.min(r.get(1).asDouble(), r.get(3).asDouble()), y1 = Math.max(r.get(1).asDouble(), r.get(3).asDouble());
            target = new double[] {Math.max(x0, Math.min(x1, c[0])), Math.max(y0, Math.min(y1, c[1]))};
        }
        double[] d = SeatFill.normalize(target[0] - c[0], target[1] - c[1]);
        // Snap to straight directions when close: cleaner rows
        if (Math.abs(d[0]) < 0.12) d = new double[] {0, Math.signum(d[1])};
        else if (Math.abs(d[1]) < 0.12) d = new double[] {Math.signum(d[0]), 0};
        ArrayNode a = LayoutDoc.JSON.createArrayNode();
        a.add(Math.round(d[0] * 1000) / 1000.0).add(Math.round(d[1] * 1000) / 1000.0);
        return a;
    }

    private void askScale(double pixels) {
        if (pixels < 2) return;
        TextInputDialog d = new TextInputDialog("10");
        d.initOwner(window);
        d.setTitle("Tỉ lệ");
        d.setHeaderText(String.format(Locale.ROOT, "Đoạn vừa đo dài %.0f px. Chiều dài thật là bao nhiêu mét?", pixels));
        d.setContentText("Mét:");
        d.showAndWait().ifPresent(v -> {
            double m = parse(v, -1);
            if (m <= 0) return;
            pushUndo();
            doc.setScale(m / pixels);
            changed();
            refreshForms();
            redraw();
        });
    }

    private void addPlatform(double[] p) {
        Dialog2 d = new Dialog2("Bục phụ");
        TextField size = d.field("Kích thước (px)", "60");
        ComboBox<String> shape = d.combo("Hình dạng", List.of("diamond", "square", "round"), "round");
        if (!d.ok()) return;
        pushUndo();
        ObjectNode pl = doc.platforms().addObject();
        pl.putArray("center").add(Math.round(p[0])).add(Math.round(p[1]));
        pl.put("size", Math.round(parse(size.getText(), 60)));
        pl.put("shape", shape.getValue());
        changed();
        refreshForms();
        redraw();
    }

    private void addFeature(long[] r) {
        Dialog2 d = new Dialog2("Hạng mục");
        TextField name = d.field("Tên (hiện trên sơ đồ)", "FOH");
        TextField h = d.field("Chiều cao (m)", "2.5");
        if (!d.ok()) return;
        pushUndo();
        ObjectNode f = doc.features().addObject();
        f.put("label", name.getText().isBlank() ? "FOH" : name.getText().trim());
        ArrayNode a = f.putArray("rect");
        for (long v : r) a.add(v);
        f.put("height", parse(h.getText(), 2.5));
        changed();
    }

    private void addDefaultTier() {
        ObjectNode t = doc.tiers().addObject();
        t.put("name", "Hạng 1");
        t.put("price", 1000000);
        t.put("color", "#00C853");
        t.put("description", "");
    }

    private void pushUndo() {
        undo.push(doc.root.deepCopy());
        while (undo.size() > 150) undo.removeLast();
    }

    private void undo() {
        ObjectNode prev = undo.poll();
        if (prev == null) return;
        int sel = indexOf(selected);
        Path file = doc.file;
        doc = new LayoutDoc(prev);
        doc.file = file;
        List<ObjectNode> list = doc.sectionList();
        selected = sel >= 0 && sel < list.size() ? list.get(sel) : null;
        changed();
        refreshAll();
    }

    private void changed() {
        dirty = true;
        updateTitle();
    }

    private void updateTitle() {
        window.setTitle("OTICKET Seatmap Editor – " + (doc.file == null ? "layout mới" : doc.file.getFileName()) + (dirty ? " *" : ""));
    }

    // =====================================================================
    // Hit testing and geometry
    // =====================================================================

    private ObjectNode zoneAt(double[] p) {
        List<ObjectNode> list = doc.sectionList();
        for (int i = list.size() - 1; i >= 0; i--) if (inside(LayoutDoc.polygon(list.get(i)), p)) return list.get(i);
        return null;
    }

    static boolean inside(List<double[]> poly, double[] p) {
        boolean in = false;
        for (int i = 0, j = poly.size() - 1; i < poly.size(); j = i++) {
            double[] a = poly.get(i), b = poly.get(j);
            if ((a[1] > p[1]) != (b[1] > p[1]) && p[0] < (b[0] - a[0]) * (p[1] - a[1]) / (b[1] - a[1]) + a[0]) in = !in;
        }
        return in;
    }

    private static int vertexAt(List<double[]> poly, double[] p, double tol) {
        for (int i = 0; i < poly.size(); i++) if (near(poly.get(i), p, tol)) return i;
        return -1;
    }

    private static int edgeAt(List<double[]> poly, double[] p, double tol) {
        int best = -1;
        double bestD = tol;
        for (int i = 0; i < poly.size(); i++) {
            double[] a = poly.get(i), b = poly.get((i + 1) % poly.size());
            double dx = b[0] - a[0], dy = b[1] - a[1];
            double t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy + 1e-9)));
            double d = Math.hypot(a[0] + t * dx - p[0], a[1] + t * dy - p[1]);
            if (d < bestD) {
                bestD = d;
                best = i;
            }
        }
        return best;
    }

    private static boolean near(double[] a, double[] b, double tol) {
        return Math.hypot(a[0] - b[0], a[1] - b[1]) <= tol;
    }

    /** Area centroid (falls back to the vertex average for degenerate shapes). */
    static double[] centroid(List<double[]> poly) {
        double a = 0, cx = 0, cy = 0;
        for (int i = 0; i < poly.size(); i++) {
            double[] p = poly.get(i), q = poly.get((i + 1) % poly.size());
            double cross = p[0] * q[1] - q[0] * p[1];
            a += cross;
            cx += (p[0] + q[0]) * cross;
            cy += (p[1] + q[1]) * cross;
        }
        if (Math.abs(a) < 1e-6) {
            double sx = 0, sy = 0;
            for (double[] p : poly) {
                sx += p[0];
                sy += p[1];
            }
            return new double[] {sx / poly.size(), sy / poly.size()};
        }
        return new double[] {cx / (3 * a), cy / (3 * a)};
    }

    private static double[][] split(List<double[]> poly) {
        double[] xs = new double[poly.size()], ys = new double[poly.size()];
        for (int i = 0; i < poly.size(); i++) {
            xs[i] = poly.get(i)[0];
            ys[i] = poly.get(i)[1];
        }
        return new double[][] {xs, ys};
    }

    private int totalSeats() {
        int n = 0;
        for (ObjectNode s : doc.sectionList()) n += doc.seatsOf(s).size();
        return n;
    }

    private int indexOf(ObjectNode s) {
        List<ObjectNode> list = doc.sectionList();
        for (int i = 0; i < list.size(); i++) if (list.get(i) == s) return i;
        return -1;
    }

    // =====================================================================
    // Side panels
    // =====================================================================

    private void refreshAll() {
        refreshZones();
        refreshTiers();
        refreshForms();
        eventJson.setText(eventText());
        updateTitle();
        redraw();
    }

    private void refreshForms() {
        if (zoneForm != null) zoneForm.load(selected);
        if (stageForm != null) stageForm.load();
    }

    private void select(ObjectNode s) {
        selected = s;
        if (s == null) zoneList.getSelectionModel().clearSelection();
        else if (zoneList.getSelectionModel().getSelectedItem() != s) zoneList.getSelectionModel().select(s);
        zoneForm.load(s);
        redraw();
    }

    // --- zones ---

    private Node zonesPanel() {
        zoneList.setCellFactory(v -> new ListCell<>() {
            @Override
            protected void updateItem(ObjectNode s, boolean empty) {
                super.updateItem(s, empty);
                if (empty || s == null) {
                    setText(null);
                    setGraphic(null);
                    return;
                }
                Rectangle sw = new Rectangle(12, 12, color(doc.tierColor(s.path("tier").asText())));
                sw.setArcWidth(4);
                sw.setArcHeight(4);
                setGraphic(sw);
                setText(s.path("code").asText() + " · " + s.path("name").asText() + "   (" + doc.seatsOf(s).size()
                        + ("standing".equals(s.path("kind").asText()) ? " chỗ đứng)" : " ghế)"));
            }
        });
        zoneList.getSelectionModel().selectedItemProperty().addListener((o, a, b) -> {
            if (b != selected) {
                selected = b;
                zoneForm.load(b);
                redraw();
            }
        });
        zoneList.setPrefHeight(260);

        Button up = button("↑", "Lên trên (thứ tự hiển thị)", e -> moveInList(-1));
        Button down = button("↓", "Xuống dưới", e -> moveInList(1));
        Button mirror = button("Nhân bản đối xứng", "Tạo khu đối xứng qua đường dọc đi qua gốc tọa độ", e -> mirrorSelected());
        Button del = button("Xoá", "Delete", e -> deleteSelected());
        HBox actions = new HBox(6, up, down, mirror, spacer(), del);

        zoneForm = new ZoneForm();
        VBox box = new VBox(8, zoneList, actions, new Separator(), zoneForm.grid);
        box.setPadding(new Insets(10));
        VBox.setVgrow(zoneList, Priority.ALWAYS);
        return box;
    }

    private void moveInList(int dir) {
        int i = indexOf(selected);
        int j = i + dir;
        ArrayNode arr = doc.sections();
        if (i < 0 || j < 0 || j >= arr.size()) return;
        pushUndo();
        JsonNode a = arr.get(i);
        arr.set(i, arr.get(j));
        arr.set(j, a);
        changed();
        refreshZones();
        select(selected);
    }

    private void refreshZones() {
        ObservableList<ObjectNode> items = FXCollections.observableArrayList(doc.sectionList());
        zoneList.setItems(items);
        if (selected != null && items.contains(selected)) zoneList.getSelectionModel().select(selected);
        zoneList.refresh();
    }

    /** Properties of the selected zone. Every field writes straight into the section's JSON. */
    private final class ZoneForm {
        final GridPane grid = new GridPane();
        final TextField code = new TextField(), name = new TextField(), seat = new TextField(), row = new TextField(),
                base = new TextField(), rise = new TextField(), fx = new TextField(), fy = new TextField(),
                pad = new TextField(), label = new TextField();
        final ComboBox<String> kind = new ComboBox<>(FXCollections.observableArrayList("seated", "standing"));
        final ComboBox<String> tier = new ComboBox<>();
        final ComboBox<String> assignment = new ComboBox<>(FXCollections.observableArrayList("pick", "random", "payment_order"));
        final Label info = new Label();
        boolean loading;

        ZoneForm() {
            grid.setHgap(8);
            grid.setVgap(6);
            int r = 0;
            row(r++, "Mã khu", code, "Ngắn, duy nhất: VIP, LAKE-L, A1...");
            row(r++, "Tên hiển thị", name, null);
            row(r++, "Loại", kind, "seated = ghế ngồi đánh số, standing = khu đứng (chỉ chọn số lượng)");
            row(r++, "Hạng vé", tier, null);
            row(r++, "Xếp ghế", assignment, "pick = khách tự chọn ghế, random = bốc ngẫu nhiên, payment_order = ai trả trước được ghế tốt hơn");
            row(r++, "Cách ghế / hàng (m)", pair(seat, row), "Khoảng cách 2 ghế cạnh nhau và 2 hàng liên tiếp");
            row(r++, "Cao hàng đầu / mỗi hàng (m)", pair(base, rise), "base = độ cao hàng A, rise = cao thêm mỗi hàng (khán đài dốc)");
            Button toStage = button("→ sân khấu", "Tính hướng nhìn về điểm gần nhất của sân khấu", e -> {
                if (selected == null) return;
                pushUndo();
                selected.set("facing", facingToStage(selected));
                changed();
                load(selected);
                redraw();
            });
            HBox facing = new HBox(6, fx, fy, toStage);
            fx.setPrefColumnCount(5);
            fy.setPrefColumnCount(5);
            row(r++, "Hướng nhìn (x, y)", facing, "Hướng ghế quay mặt, [0, -1] = thẳng lên sân khấu ở phía trên ảnh");
            row(r++, "Số chữ số ghế", pad, "seat_pad: 2 -> ghế A01 thay vì A1 (trống = không thêm 0)");
            row(r++, "Mẫu tên ghế", label, "Trống = mặc định. Dùng {zone} {row} {seat}");
            grid.add(info, 0, r, 2, 1);
            info.setStyle("-fx-text-fill: #666;");
            info.setWrapText(true);

            commit(code, v -> {
                String c = v.trim().toUpperCase(Locale.ROOT);
                if (!c.isEmpty() && !c.equals(selected.path("code").asText())) selected.put("code", doc.uniqueCode(c));
            });
            commit(name, v -> selected.put("name", v.trim()));
            commit(seat, v -> spacing(0, v));
            commit(row, v -> spacing(1, v));
            commit(base, v -> optNumber("base", v));
            commit(rise, v -> optNumber("rise", v));
            commit(fx, v -> facing(0, v));
            commit(fy, v -> facing(1, v));
            commit(pad, v -> {
                int n = (int) parse(v, 0);
                if (n > 0) selected.put("seat_pad", n);
                else selected.remove("seat_pad");
            });
            commit(label, v -> {
                if (v.isBlank()) selected.remove("label");
                else selected.put("label", v.trim());
            });
            kind.setOnAction(e -> edit(() -> {
                selected.put("kind", kind.getValue());
                assignment.setDisable("standing".equals(kind.getValue()));
            }));
            tier.setOnAction(e -> edit(() -> selected.put("tier", tier.getValue())));
            assignment.setOnAction(e -> edit(() -> {
                if ("pick".equals(assignment.getValue())) selected.remove("assignment");
                else selected.put("assignment", assignment.getValue());
            }));
            load(null);
        }

        private void row(int r, String text, Node field, String tip) {
            Label l = new Label(text);
            if (tip != null) {
                l.setTooltip(new Tooltip(tip));
                if (field instanceof javafx.scene.control.Control c) c.setTooltip(new Tooltip(tip));
            }
            grid.add(l, 0, r);
            grid.add(field, 1, r);
            GridPane.setHgrow(field, Priority.ALWAYS);
        }

        private HBox pair(TextField a, TextField b) {
            a.setPrefColumnCount(6);
            b.setPrefColumnCount(6);
            return new HBox(6, a, b);
        }

        private void spacing(int i, String v) {
            JsonNode sp = selected.path("spacing");
            double s0 = sp.path(0).asDouble(0.55), s1 = sp.path(1).asDouble(0.9);
            double n = parse(v, i == 0 ? s0 : s1);
            if (n <= 0) return;
            selected.putArray("spacing").add(i == 0 ? n : s0).add(i == 1 ? n : s1);
        }

        private void facing(int i, String v) {
            JsonNode f = selected.path("facing");
            double a = f.path(0).asDouble(0), b = f.path(1).asDouble(-1);
            double n = parse(v, i == 0 ? a : b);
            selected.putArray("facing").add(i == 0 ? n : a).add(i == 1 ? n : b);
        }

        private void optNumber(String key, String v) {
            if (v.isBlank()) selected.remove(key);
            else selected.put(key, parse(v, 0));
        }

        /** Commit on Enter and when the field loses focus. */
        private void commit(TextField f, Consumer<String> apply) {
            f.setOnAction(e -> edit(() -> apply.accept(f.getText())));
            f.focusedProperty().addListener((o, was, now) -> {
                if (was && !now) edit(() -> apply.accept(f.getText()));
            });
        }

        private void edit(Runnable r) {
            if (loading || selected == null) return;
            String before = selected.toString();
            ObjectNode snap = doc.root.deepCopy();
            r.run();
            if (before.equals(selected.toString())) return; // nothing changed
            undo.push(snap);
            changed();
            zoneList.refresh();
            load(selected);
            redraw();
        }

        void load(ObjectNode s) {
            loading = true;
            try {
                grid.setDisable(s == null);
                tier.setItems(FXCollections.observableArrayList(doc.tierNames()));
                if (s == null) {
                    for (TextField f : List.of(code, name, seat, row, base, rise, fx, fy, pad, label)) f.clear();
                    info.setText("Chọn một khu trên sơ đồ hoặc trong danh sách. Dùng công cụ \"Vẽ khu\" để thêm khu mới.");
                    return;
                }
                code.setText(s.path("code").asText());
                name.setText(s.path("name").asText());
                kind.setValue(s.path("kind").asText("seated"));
                tier.setValue(s.path("tier").asText());
                assignment.setValue(s.path("assignment").asText("pick"));
                assignment.setDisable("standing".equals(kind.getValue()));
                seat.setText(trim(s.path("spacing").path(0).asDouble(0)));
                row.setText(trim(s.path("spacing").path(1).asDouble(0)));
                base.setText(s.has("base") ? trim(s.path("base").asDouble()) : "");
                rise.setText(s.has("rise") ? trim(s.path("rise").asDouble()) : "");
                fx.setText(trim(s.path("facing").path(0).asDouble(0)));
                fy.setText(trim(s.path("facing").path(1).asDouble(-1)));
                pad.setText(s.has("seat_pad") ? s.path("seat_pad").asText() : "");
                label.setText(s.path("label").asText(""));
                List<SeatFill.Seat> seats = doc.seatsOf(s);
                long rows = seats.stream().map(SeatFill.Seat::row).distinct().count();
                info.setText(s.has("grid")
                        ? "Khu dạng lưới cố định (grid): sửa trực tiếp trong file JSON. " + seats.size() + " chỗ."
                        : seats.size() + " chỗ, " + rows + " hàng · " + LayoutDoc.polygon(s).size() + " đỉnh"
                                + (seats.isEmpty() ? "  – đa giác quá nhỏ hoặc khoảng cách quá lớn" : ""));
            } finally {
                loading = false;
            }
        }
    }

    // --- tiers ---

    private Node tiersPanel() {
        tierTable.setEditable(true);
        tierTable.setColumnResizePolicy(TableView.CONSTRAINED_RESIZE_POLICY_FLEX_LAST_COLUMN);

        TableColumn<ObjectNode, String> color = new TableColumn<>("Màu");
        color.setCellValueFactory(c -> new SimpleStringProperty(c.getValue().path("color").asText("#9E9E9E")));
        color.setCellFactory(c -> new TableCell<>() {
            final javafx.scene.control.ColorPicker picker = new javafx.scene.control.ColorPicker();
            {
                picker.setStyle("-fx-color-label-visible: false;");
                picker.setOnAction(e -> {
                    ObjectNode t = getTableRow() == null ? null : getTableRow().getItem();
                    if (t == null) return;
                    pushUndo();
                    t.put("color", hex(picker.getValue()));
                    changed();
                    zoneList.refresh();
                    redraw();
                });
            }

            @Override
            protected void updateItem(String v, boolean empty) {
                super.updateItem(v, empty);
                if (empty || v == null) {
                    setGraphic(null);
                    return;
                }
                picker.setValue(color(v));
                setGraphic(picker);
            }
        });
        color.setPrefWidth(70);
        color.setMaxWidth(80);

        TableColumn<ObjectNode, String> name = textColumn("Tên hạng vé", "name", (t, v) -> {
            String old = t.path("name").asText();
            String nv = v.trim();
            if (nv.isEmpty() || nv.equals(old)) return;
            t.put("name", nv);
            // Keep zones pointing at the renamed tier
            for (ObjectNode s : doc.sectionList()) if (old.equals(s.path("tier").asText())) s.put("tier", nv);
        });
        TableColumn<ObjectNode, String> price = textColumn("Giá (VND)", "price", (t, v) -> {
            long p = (long) parse(v.replaceAll("[^0-9]", ""), -1);
            if (p > 0) t.put("price", p);
        });
        TableColumn<ObjectNode, String> desc = textColumn("Mô tả (≤ 300 ký tự)", "description", (t, v) -> t.put("description", v.trim()));
        name.setPrefWidth(120);
        price.setPrefWidth(95);
        tierTable.getColumns().setAll(List.of(color, name, price, desc));

        Button add = button("Thêm hạng vé", null, e -> {
            pushUndo();
            ObjectNode t = doc.tiers().addObject();
            t.put("name", "Hạng " + doc.tiers().size());
            t.put("price", 500000);
            t.put("color", "#2196F3");
            t.put("description", "");
            changed();
            refreshTiers();
        });
        Button del = button("Xoá", null, e -> {
            ObjectNode t = tierTable.getSelectionModel().getSelectedItem();
            if (t == null) return;
            pushUndo();
            ArrayNode arr = doc.tiers();
            for (int i = 0; i < arr.size(); i++) if (arr.get(i) == t) arr.remove(i);
            changed();
            refreshTiers();
        });
        Button up = button("↑", "Thứ tự hiển thị (đắt nhất nên ở trên)", e -> moveTier(-1));
        Button down = button("↓", null, e -> moveTier(1));
        Label note = new Label("Nhấp đúp vào ô để sửa. Đổi tên hạng vé sẽ tự cập nhật các khu đang dùng nó.");
        note.setWrapText(true);
        note.setStyle("-fx-text-fill: #666;");
        VBox box = new VBox(8, tierTable, new HBox(6, add, up, down, spacer(), del), note);
        box.setPadding(new Insets(10));
        VBox.setVgrow(tierTable, Priority.ALWAYS);
        return box;
    }

    private TableColumn<ObjectNode, String> textColumn(String title, String key, java.util.function.BiConsumer<ObjectNode, String> apply) {
        TableColumn<ObjectNode, String> c = new TableColumn<>(title);
        c.setCellValueFactory(v -> new SimpleStringProperty(v.getValue().path(key).asText("")));
        c.setCellFactory(TextFieldTableCell.forTableColumn(new DefaultStringConverter()));
        c.setOnEditCommit(e -> {
            pushUndo();
            apply.accept(e.getRowValue(), e.getNewValue() == null ? "" : e.getNewValue());
            changed();
            refreshTiers();
            zoneList.refresh();
            zoneForm.load(selected);
            redraw();
        });
        return c;
    }

    private void moveTier(int dir) {
        ObjectNode t = tierTable.getSelectionModel().getSelectedItem();
        ArrayNode arr = doc.tiers();
        int i = -1;
        for (int k = 0; k < arr.size(); k++) if (arr.get(k) == t) i = k;
        int j = i + dir;
        if (i < 0 || j < 0 || j >= arr.size()) return;
        pushUndo();
        JsonNode a = arr.get(i);
        arr.set(i, arr.get(j));
        arr.set(j, a);
        changed();
        refreshTiers();
        tierTable.getSelectionModel().select(t);
    }

    private void refreshTiers() {
        List<ObjectNode> list = new ArrayList<>();
        for (JsonNode t : doc.tiers()) if (t instanceof ObjectNode o) list.add(o);
        tierTable.setItems(FXCollections.observableArrayList(list));
        tierTable.refresh();
        if (zoneForm != null) zoneForm.load(selected);
    }

    // --- image & stage ---

    private Node stagePanel() {
        stageForm = new StageForm();
        VBox box = new VBox(8, stageForm.grid);
        box.setPadding(new Insets(10));
        return box;
    }

    private final class StageForm {
        final GridPane grid = new GridPane();
        final TextField file = new TextField(), scale = new TextField(), ox = new TextField(), oy = new TextField(),
                height = new TextField(), screenW = new TextField(), screenH = new TextField();
        final CheckBox backdrop = new CheckBox("Dùng ảnh làm nền sơ đồ chọn ghế (backdrop)");
        final ComboBox<String> set = new ComboBox<>(FXCollections.observableArrayList("", "castle"));
        final ComboBox<String> lighting = new ComboBox<>(FXCollections.observableArrayList("festival", "arena", "theater", "club"));
        final ListView<String> extras = new ListView<>();
        boolean loading;

        StageForm() {
            grid.setHgap(8);
            grid.setVgap(6);
            int r = 0;
            grid.add(bold("Ảnh sơ đồ"), 0, r++, 2, 1);
            add(r++, "Đường dẫn web", file, "Đường dẫn ảnh trên website, ví dụ /images/events/<slug>/so-do.jpg");
            add(r++, "Tỉ lệ (m / px)", scale, "Đo bằng công cụ Tỉ lệ");
            ox.setPrefColumnCount(6);
            oy.setPrefColumnCount(6);
            add(r++, "Gốc (px)", new HBox(6, ox, oy), "Giữa mép trước sân khấu (công cụ Gốc)");
            grid.add(backdrop, 0, r++, 2, 1);
            grid.add(new Separator(), 0, r++, 2, 1);
            grid.add(bold("Sân khấu 3D"), 0, r++, 2, 1);
            add(r++, "Chiều cao sân khấu (m)", height, null);
            add(r++, "Dàn dựng (set)", set, "castle = sân khấu lâu đài; trống = sân khấu thường");
            add(r++, "Ánh sáng", lighting, null);
            screenW.setPrefColumnCount(6);
            screenH.setPrefColumnCount(6);
            add(r++, "Màn LED rộng × cao (m)", new HBox(6, screenW, screenH), "Trống = mặc định theo loại địa điểm");
            grid.add(new Label("Bục phụ và hạng mục (chọn rồi bấm Xoá):"), 0, r++, 2, 1);
            extras.setPrefHeight(150);
            grid.add(extras, 0, r++, 2, 1);
            Button delExtra = button("Xoá mục đã chọn", null, e -> deleteExtra());
            Button delStage = button("Xoá sân khấu", null, e -> {
                pushUndo();
                doc.stage().remove("rect");
                changed();
                redraw();
            });
            grid.add(new HBox(6, delExtra, delStage), 0, r, 2, 1);

            commit(file, v -> doc.image().put("file", v.trim()));
            commit(scale, v -> {
                double s = parse(v, -1);
                if (s > 0) doc.setScale(s);
            });
            commit(ox, v -> doc.setOrigin(parse(v, doc.origin()[0]), doc.origin()[1]));
            commit(oy, v -> doc.setOrigin(doc.origin()[0], parse(v, doc.origin()[1])));
            commit(height, v -> doc.stage().put("height", parse(v, 1.5)));
            commit(screenW, v -> screen());
            commit(screenH, v -> screen());
            backdrop.setOnAction(e -> edit(() -> doc.image().put("backdrop", backdrop.isSelected())));
            set.setOnAction(e -> edit(() -> {
                if (set.getValue() == null || set.getValue().isBlank()) doc.stage().remove("set");
                else doc.stage().put("set", set.getValue());
            }));
            lighting.setOnAction(e -> edit(() -> doc.stage().put("lighting", lighting.getValue())));
        }

        private void screen() {
            double w = parse(screenW.getText(), -1), h = parse(screenH.getText(), -1);
            if (w > 0 && h > 0) {
                ObjectNode s = doc.stage().putObject("screen");
                s.put("width", w);
                s.put("height", h);
            } else if (screenW.getText().isBlank() && screenH.getText().isBlank()) {
                doc.stage().remove("screen");
            }
        }

        private void deleteExtra() {
            int i = extras.getSelectionModel().getSelectedIndex();
            if (i < 0) return;
            pushUndo();
            int np = doc.platforms().size();
            if (i < np) doc.platforms().remove(i);
            else doc.features().remove(i - np);
            changed();
            load();
            redraw();
        }

        private void add(int r, String text, Node field, String tip) {
            Label l = new Label(text);
            if (tip != null) l.setTooltip(new Tooltip(tip));
            grid.add(l, 0, r);
            grid.add(field, 1, r);
            GridPane.setHgrow(field, Priority.ALWAYS);
        }

        private void commit(TextField f, Runnable1 apply) {
            f.setOnAction(e -> edit(() -> apply.run(f.getText())));
            f.focusedProperty().addListener((o, was, now) -> {
                if (was && !now) edit(() -> apply.run(f.getText()));
            });
        }

        private void edit(Runnable r) {
            if (loading) return;
            String before = doc.root.toString();
            ObjectNode snap = doc.root.deepCopy();
            r.run();
            if (before.equals(doc.root.toString())) return;
            undo.push(snap);
            changed();
            load();
            zoneList.refresh();
            redraw();
        }

        void load() {
            loading = true;
            try {
                file.setText(doc.image().path("file").asText(""));
                scale.setText(trim(doc.scale()));
                ox.setText(trim(doc.origin()[0]));
                oy.setText(trim(doc.origin()[1]));
                backdrop.setSelected(doc.image().path("backdrop").asBoolean(false));
                height.setText(trim(doc.stage().path("height").asDouble(1.5)));
                set.setValue(doc.stage().path("set").asText(""));
                lighting.setValue(doc.stage().path("lighting").asText("festival"));
                JsonNode sc = doc.stage().path("screen");
                screenW.setText(sc.has("width") ? trim(sc.path("width").asDouble()) : "");
                screenH.setText(sc.has("height") ? trim(sc.path("height").asDouble()) : "");
                List<String> items = new ArrayList<>();
                for (JsonNode p : doc.platforms()) {
                    items.add("Bục " + p.path("shape").asText("diamond") + " " + p.path("size").asText() + "px tại " + p.path("center"));
                }
                for (JsonNode f : doc.features()) items.add(f.path("label").asText("?") + " " + f.path("rect") + ", cao " + f.path("height").asText("2.5") + " m");
                extras.setItems(FXCollections.observableArrayList(items));
            } finally {
                loading = false;
            }
        }
    }

    @FunctionalInterface
    private interface Runnable1 {
        void run(String v);
    }

    // --- event JSON ---

    private static final List<String> EVENT_KEYS = List.of("organizer", "venue", "event");

    private Node eventPanel() {
        eventJson.setStyle("-fx-font-family: 'Consolas', 'Menlo', monospace; -fx-font-size: 12px;");
        eventJson.setWrapText(false);
        Button apply = button("Áp dụng", "Kiểm tra JSON và ghi vào layout", e -> applyEventJson());
        Button reset = button("Hoàn tác ô này", null, e -> eventJson.setText(eventText()));
        Label note = new Label("Thông tin sự kiện, ban tổ chức và địa điểm (giống các file trong database/layouts). "
                + "Những gì editor không hiểu đều được giữ nguyên khi lưu.");
        note.setWrapText(true);
        note.setStyle("-fx-text-fill: #666;");
        VBox box = new VBox(8, note, eventJson, new HBox(6, apply, reset));
        box.setPadding(new Insets(10));
        VBox.setVgrow(eventJson, Priority.ALWAYS);
        return box;
    }

    private String eventText() {
        ObjectNode o = LayoutDoc.JSON.createObjectNode();
        for (String k : EVENT_KEYS) {
            JsonNode v = doc.root.get(k);
            o.set(k, v != null ? v.deepCopy() : LayoutDoc.JSON.createObjectNode());
        }
        return JsonOut.write(o);
    }

    private void applyEventJson() {
        JsonNode n;
        try {
            n = LayoutDoc.JSON.readTree(eventJson.getText());
        } catch (IOException ex) {
            error("JSON không hợp lệ", ex.getMessage());
            return;
        }
        if (!(n instanceof ObjectNode o)) {
            error("JSON không hợp lệ", "Cần một đối tượng { \"organizer\": …, \"venue\": …, \"event\": … }");
            return;
        }
        pushUndo();
        for (String k : EVENT_KEYS) {
            JsonNode v = o.get(k);
            if (v == null || v.isObject() && v.isEmpty()) doc.root.remove(k);
            else doc.root.set(k, v);
        }
        changed();
        eventJson.setText(eventText());
    }

    // =====================================================================
    // Small helpers
    // =====================================================================

    private Button button(String text, String tip, javafx.event.EventHandler<javafx.event.ActionEvent> h) {
        Button b = new Button(text);
        if (tip != null) b.setTooltip(new Tooltip(tip));
        b.setOnAction(h);
        return b;
    }

    private static Region spacer() {
        Region r = new Region();
        HBox.setHgrow(r, Priority.ALWAYS);
        return r;
    }

    private static Label bold(String s) {
        Label l = new Label(s);
        l.setStyle("-fx-font-weight: bold;");
        return l;
    }

    private FileChooser chooser(String title, String desc, String... ext) {
        FileChooser fc = new FileChooser();
        fc.setTitle(title);
        fc.getExtensionFilters().add(new FileChooser.ExtensionFilter(desc, ext));
        Path start = doc.file != null ? doc.file.getParent() : Path.of("").toAbsolutePath();
        for (Path p = start; p != null; p = p.getParent()) {
            Path layouts = p.resolve("database/layouts");
            if (Files.isDirectory(layouts) && ext[0].equals("*.json")) {
                fc.setInitialDirectory(layouts.toFile());
                return fc;
            }
        }
        if (start != null && Files.isDirectory(start)) fc.setInitialDirectory(start.toFile());
        return fc;
    }

    private void info(String title, String text) {
        Alert a = new Alert(Alert.AlertType.INFORMATION, text, ButtonType.OK);
        a.initOwner(window);
        a.setTitle(title);
        a.setHeaderText(null);
        a.showAndWait();
    }

    private void error(String title, String text) {
        Alert a = new Alert(Alert.AlertType.ERROR, text, ButtonType.OK);
        a.initOwner(window);
        a.setTitle(title);
        a.setHeaderText(null);
        a.showAndWait();
    }

    /** Small form dialog: fields added one by one, ok() shows it. */
    private final class Dialog2 {
        final javafx.scene.control.Dialog<ButtonType> d = new javafx.scene.control.Dialog<>();
        final GridPane grid = new GridPane();
        int rows;

        Dialog2(String title) {
            d.initOwner(window);
            d.setTitle(title);
            d.getDialogPane().getButtonTypes().addAll(ButtonType.OK, ButtonType.CANCEL);
            grid.setHgap(8);
            grid.setVgap(8);
            grid.setPadding(new Insets(12));
            d.getDialogPane().setContent(grid);
        }

        TextField field(String label, String value) {
            TextField f = new TextField(value);
            grid.add(new Label(label), 0, rows);
            grid.add(f, 1, rows++);
            if (rows == 1) Platform.runLater(f::requestFocus);
            return f;
        }

        ComboBox<String> combo(String label, List<String> items, String value) {
            ComboBox<String> c = new ComboBox<>(FXCollections.observableArrayList(items));
            c.setValue(value);
            grid.add(new Label(label), 0, rows);
            grid.add(c, 1, rows++);
            return c;
        }

        boolean ok() {
            Optional<ButtonType> r = d.showAndWait();
            return r.isPresent() && r.get() == ButtonType.OK;
        }
    }

    static double parse(String s, double def) {
        try {
            return Double.parseDouble(s.trim().replace(',', '.'));
        } catch (Exception e) {
            return def;
        }
    }

    /** 0.55 -> "0.55", 2.0 -> "2" */
    static String trim(double v) {
        if (v == Math.rint(v) && Math.abs(v) < 1e12) return String.valueOf((long) v);
        String s = String.format(Locale.ROOT, "%.5f", v);
        return s.replaceAll("0+$", "").replaceAll("\\.$", "");
    }

    private static String fmtM(double[] m) {
        return "(" + trim(m[0]) + ", " + trim(m[1]) + ")";
    }

    private static Color color(String hex) {
        try {
            return Color.web(hex);
        } catch (Exception e) {
            return Color.GRAY;
        }
    }

    private static String hex(Color c) {
        return String.format("#%02X%02X%02X", Math.round(c.getRed() * 255), Math.round(c.getGreen() * 255), Math.round(c.getBlue() * 255));
    }
}
