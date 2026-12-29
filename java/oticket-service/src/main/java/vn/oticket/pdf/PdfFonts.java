package vn.oticket.pdf;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

import com.lowagie.text.pdf.BaseFont;

/**
 * Unicode fonts for PDFs. The built-in PDF fonts have no Vietnamese letters, so a TTF is embedded:
 * PDF_FONT / PDF_FONT_BOLD if set, otherwise the first common system font found (Windows, Linux, macOS).
 */
@Component
public class PdfFonts {

    private static final List<String[]> CANDIDATES = List.of(
            new String[] {"C:/Windows/Fonts/arial.ttf", "C:/Windows/Fonts/arialbd.ttf"},
            new String[] {"C:/Windows/Fonts/segoeui.ttf", "C:/Windows/Fonts/segoeuib.ttf"},
            new String[] {"/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf", "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"},
            new String[] {"/usr/share/fonts/dejavu/DejaVuSans.ttf", "/usr/share/fonts/dejavu/DejaVuSans-Bold.ttf"},
            new String[] {"/usr/share/fonts/TTF/DejaVuSans.ttf", "/usr/share/fonts/TTF/DejaVuSans-Bold.ttf"},
            new String[] {"/System/Library/Fonts/Supplemental/Arial.ttf", "/System/Library/Fonts/Supplemental/Arial Bold.ttf"});

    private final List<String[]> tries = new ArrayList<>();
    private BaseFont regular;
    private BaseFont bold;

    public PdfFonts(@Value("${oticket.pdf-font:}") String font, @Value("${oticket.pdf-font-bold:}") String fontBold) {
        if (!font.isBlank()) tries.add(new String[] {font, fontBold.isBlank() ? font : fontBold});
        tries.addAll(CANDIDATES);
    }

    /** Loaded on first use, so the load test (no PDFs) also runs on machines without these fonts. */
    private synchronized void load() {
        if (regular != null) return;
        String[] found = tries.stream().filter(p -> Files.isReadable(Path.of(p[0]))).findFirst()
                .orElseThrow(() -> new IllegalStateException(
                        "No Unicode TTF font found for PDFs. Set PDF_FONT to a .ttf file with Vietnamese glyphs."));
        try {
            regular = BaseFont.createFont(found[0], BaseFont.IDENTITY_H, BaseFont.EMBEDDED);
            bold = Files.isReadable(Path.of(found[1])) ? BaseFont.createFont(found[1], BaseFont.IDENTITY_H, BaseFont.EMBEDDED) : regular;
        } catch (IOException e) {
            throw new IllegalStateException("Cannot read PDF font " + found[0], e);
        }
    }

    public BaseFont regular() {
        load();
        return regular;
    }

    public BaseFont bold() {
        load();
        return bold;
    }
}
