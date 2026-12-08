package com.bred.rms.repositories;

/** An attachment could not be stored or fetched. The message is user-facing. */
public class AttachmentException extends Exception {
    private final boolean network;

    public AttachmentException(String message) { this(message, false); }

    public AttachmentException(String message, boolean network) {
        super(message);
        this.network = network;
    }

    public boolean isNetwork() { return network; }
}
