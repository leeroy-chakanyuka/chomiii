package com.chomiii;

import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;

@SpringBootApplication
public class ChomiiiApplication {

    public static void main(String[] args) {
        DatabaseAddress.settings(System.getenv("CHOMIII_DB_URL")).forEach(System::setProperty);
        SpringApplication.run(ChomiiiApplication.class, args);
    }
}
