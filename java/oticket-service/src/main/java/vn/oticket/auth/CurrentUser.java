package vn.oticket.auth;

/** Logged-in user, read from the Node backend's login cookie. */
public record CurrentUser(long id, String email, String fullName, String role) {

    public boolean isAdmin() {
        return "admin".equals(role);
    }
}
