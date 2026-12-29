package vn.oticket.auth;

/** Error with an HTTP status and a message shown to the user (same { error } shape as the Node API). */
public class ApiException extends RuntimeException {

    private final int status;

    public ApiException(int status, String message) {
        super(message);
        this.status = status;
    }

    public int status() {
        return status;
    }
}
