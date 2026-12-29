package vn.oticket.editor;

import java.util.Iterator;
import java.util.Map;

import com.fasterxml.jackson.core.io.JsonStringEncoder;
import com.fasterxml.jackson.databind.JsonNode;

/**
 * Readable JSON for layout files: objects are indented, but short arrays of numbers and lists of points
 * stay on one line, e.g. "polygon": [[410, 600], [1190, 600], ...] instead of one number per line.
 */
public final class JsonOut {

    private JsonOut() {}

    public static String write(JsonNode node) {
        StringBuilder b = new StringBuilder();
        write(node, b, 0);
        return b.append('\n').toString();
    }

    private static void write(JsonNode n, StringBuilder b, int depth) {
        if (n.isObject()) {
            if (n.isEmpty()) {
                b.append("{}");
                return;
            }
            b.append("{\n");
            Iterator<Map.Entry<String, JsonNode>> it = n.fields();
            while (it.hasNext()) {
                Map.Entry<String, JsonNode> e = it.next();
                indent(b, depth + 1).append(quote(e.getKey())).append(": ");
                write(e.getValue(), b, depth + 1);
                if (it.hasNext()) b.append(',');
                b.append('\n');
            }
            indent(b, depth).append('}');
        } else if (n.isArray()) {
            if (n.isEmpty()) {
                b.append("[]");
            } else if (inline(n)) {
                b.append(compact(n));
            } else {
                b.append("[\n");
                for (int i = 0; i < n.size(); i++) {
                    indent(b, depth + 1);
                    write(n.get(i), b, depth + 1);
                    if (i < n.size() - 1) b.append(',');
                    b.append('\n');
                }
                indent(b, depth).append(']');
            }
        } else {
            b.append(n.isTextual() ? quote(n.asText()) : n.toString());
        }
    }

    /** Numbers / booleans only, or arrays of those (points). Strings stay one per line (they can be long). */
    private static boolean inline(JsonNode arr) {
        for (JsonNode x : arr) {
            if (x.isArray()) {
                for (JsonNode y : x) if (!(y.isNumber() || y.isBoolean())) return false;
            } else if (!(x.isNumber() || x.isBoolean())) {
                return false;
            }
        }
        return true;
    }

    private static String compact(JsonNode arr) {
        StringBuilder b = new StringBuilder("[");
        for (int i = 0; i < arr.size(); i++) {
            if (i > 0) b.append(", ");
            JsonNode x = arr.get(i);
            b.append(x.isArray() ? compact(x) : x.toString());
        }
        return b.append(']').toString();
    }

    private static String quote(String s) {
        return '"' + new String(JsonStringEncoder.getInstance().quoteAsString(s)) + '"';
    }

    private static StringBuilder indent(StringBuilder b, int depth) {
        return b.append("  ".repeat(depth));
    }
}
