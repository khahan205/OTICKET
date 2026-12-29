package vn.oticket;

import java.util.Arrays;

import org.springframework.boot.SpringApplication;
import org.springframework.boot.WebApplicationType;
import org.springframework.boot.autoconfigure.SpringBootApplication;

/**
 * OTICKET Java service.
 *
 * <ul>
 *   <li>Normal start: HTTP API on port 8080 under /jx (reports, e-ticket PDFs, recommendations).</li>
 *   <li>{@code --loadtest ...}: runs the seat rush load test against the Node API and exits (no web server).</li>
 * </ul>
 */
@SpringBootApplication
public class OticketServiceApplication {

    public static void main(String[] args) {
        SpringApplication app = new SpringApplication(OticketServiceApplication.class);
        if (Arrays.asList(args).contains("--loadtest")) {
            app.setWebApplicationType(WebApplicationType.NONE);
            app.setAdditionalProfiles("loadtest");
            System.exit(SpringApplication.exit(app.run(args)));
        }
        app.run(args);
    }
}
