package vn.oticket.recommend;

import java.util.Arrays;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

import jakarta.servlet.http.HttpServletRequest;

import org.springframework.http.CacheControl;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import vn.oticket.auth.AuthService;
import vn.oticket.auth.CurrentUser;

/**
 * GET /jx/recommendations?limit=8&exclude=slug&seen=a,b,c&practiced=x,y
 * Works logged out too (then only the slugs sent by the browser and popularity are used).
 */
@RestController
public class RecommendationController {

    private final AuthService auth;
    private final RecommendationService service;

    public RecommendationController(AuthService auth, RecommendationService service) {
        this.auth = auth;
        this.service = service;
    }

    @GetMapping("/jx/recommendations")
    public ResponseEntity<Map<String, Object>> recommendations(
            @RequestParam(defaultValue = "8") int limit,
            @RequestParam(defaultValue = "") String exclude,
            @RequestParam(defaultValue = "") String seen,
            @RequestParam(defaultValue = "") String practiced,
            HttpServletRequest req) {
        Long userId = auth.currentUser(req).map(CurrentUser::id).orElse(null);
        List<RecommendationService.Result> items = service.recommend(userId, slugs(seen, 20), slugs(practiced, 20), slugs(exclude, 5),
                Math.max(1, Math.min(limit, 24)));
        return ResponseEntity.ok()
                .cacheControl(CacheControl.noStore()) // personal: never cache
                .body(Map.of("items", items));
    }

    /** Comma separated slugs, order kept (newest first for "seen"), invalid ones dropped. */
    static List<String> slugs(String csv, int max) {
        Set<String> out = new LinkedHashSet<>();
        Arrays.stream(csv.split(",")).map(String::trim)
                .filter(s -> s.matches("[a-z0-9-]{1,200}"))
                .limit(max)
                .forEach(out::add);
        return List.copyOf(out);
    }
}
