package vn.oticket.editor;

import javafx.application.Application;

/**
 * Entry point of the runnable jar. A plain main class (not the Application subclass itself) lets the shaded jar
 * start without a JavaFX module path. Optional argument: a layout JSON file to open.
 */
public final class Launcher {

    private Launcher() {}

    public static void main(String[] args) {
        Application.launch(SeatmapEditor.class, args);
    }
}
