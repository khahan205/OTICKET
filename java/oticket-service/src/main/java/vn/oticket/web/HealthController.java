package vn.oticket.web;

import java.util.Map;

import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
public class HealthController {

    @GetMapping("/jx/health")
    public Map<String, Object> health() {
        return Map.of("ok", true, "service", "oticket-java");
    }
}
